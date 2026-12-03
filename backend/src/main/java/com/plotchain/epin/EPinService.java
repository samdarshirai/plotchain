package com.plotchain.epin;

import com.plotchain.associate.Associate;
import com.plotchain.associate.AssociateNotActiveException;
import com.plotchain.associate.AssociateNotFoundException;
import com.plotchain.associate.AssociateNotPendingException;
import com.plotchain.associate.AssociateNominee;
import com.plotchain.associate.AssociateNomineeRepository;
import com.plotchain.associate.AssociateProvisioningService;
import com.plotchain.associate.AssociateStatusCache;
import com.plotchain.associate.AssociateRepository;
import com.plotchain.associate.AssociateStatus;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Set;
import java.util.List;
import java.util.UUID;

@Service
public class EPinService {

    private final EPinRepository epinRepository;
    private final AssociateRepository associateRepository;
    private final EPinEventRepository epinEventRepository;
    private final Clock clock;
    private final AssociateStatusCache associateStatusCache;
    private final AssociateProvisioningService provisioningService;
    private final AssociateNomineeRepository nomineeRepository;

    public EPinService(EPinRepository epinRepository, AssociateRepository associateRepository,
                       EPinEventRepository epinEventRepository, Clock clock,
                       AssociateStatusCache associateStatusCache,
                       AssociateProvisioningService provisioningService,
                       AssociateNomineeRepository nomineeRepository) {
        this.provisioningService = provisioningService;
        this.nomineeRepository = nomineeRepository;
        this.epinRepository = epinRepository;
        this.associateRepository = associateRepository;
        this.epinEventRepository = epinEventRepository;
        this.clock = clock;
        this.associateStatusCache = associateStatusCache;
    }

    // epin-domain unit 1 (docs/superpowers/specs/role-capability/2026-08-03-epin-domain-design.md,
    // Flows "Generate a batch"): one batchId shared by every row this call creates. Each code is
    // generated via EPinCodeGenerator and defensively retried on an existsByCode collision
    // (Decision 3) before the row is built and saved.
    @Transactional
    public EPinBatchResponse generateBatch(CreateEPinBatchRequest request, UUID actorId) {
        int batchId;
        do {
            batchId = java.util.concurrent.ThreadLocalRandom.current().nextInt(10000, 100000);
        } while (epinRepository.existsByBatchId(batchId)); // ponytail: 90k pool, widen to 6 digits if nearly full
        Instant generatedAt = clock.instant();
        List<String> codes = new ArrayList<>();

        for (int i = 0; i < request.count(); i++) {
            String code;
            do {
                code = EPinCodeGenerator.generate();
            } while (epinRepository.existsByCode(code));

            EPin epin = new EPin();
            epin.setId(UUID.randomUUID());
            epin.setCode(code);
            epin.setBatchId(batchId);
            epin.setStatus(EPinStatus.UNUSED);
            epin.setGeneratedBy(actorId);
            epin.setGeneratedAt(generatedAt);
            epin.setExpiresAt(request.expiresAt());
            if (request.pinType() != null) epin.setPinType(request.pinType());
            if (request.pinValue() != null) epin.setPinValue(request.pinValue());
            epinRepository.save(epin);
            recordEvent(epin.getId(), EPinEventType.GENERATED, actorId, null, null, null);
            codes.add(code);
        }

        return new EPinBatchResponse(batchId, request.count(), codes, generatedAt, request.expiresAt());
    }

    // epin-domain unit 2 (Flows "Admin register"): three independently-optional filters, same
    // null-safe pattern as LedgerService.adminList -- passed straight through to
    // EPinRepository.search unchanged. No batch-resolved associate enrichment (see
    // EPinResponse's own comment for why).
    public EPinPageResponse list(EPinStatus status, EPinType pinType, UUID redeemedTo, Integer batchId, UUID allocatedTo,
                                 boolean expiredOnly, int page, int size) {
        Page<EPin> result = epinRepository.search(status, pinType, redeemedTo, batchId, allocatedTo, expiredOnly,
            clock.instant(), PageRequest.of(page, size));
        List<EPinResponse> epins = result.getContent().stream().map(this::toResponse).toList();
        return new EPinPageResponse(epins, page, size, result.getTotalElements());
    }

    public EPinStatsResponse stats() {
        long[][] c = new long[2][4]; // [type][generated, used, allocated, unused]
        for (Object[] r : epinRepository.countByTypeAndStatus()) {
            long[] t = c[r[0] == EPinType.TOPUP ? 0 : 1];
            long n = (Long) r[2];
            t[0] += n;
            switch ((EPinStatus) r[1]) {
                case USED -> t[1] += n;
                case ALLOCATED -> t[2] += n;
                case UNUSED -> t[3] += n;
                default -> { }
            }
        }
        return new EPinStatsResponse(
            new EPinStatsResponse.Counts(c[0][0], c[0][1], c[0][2], c[0][3]),
            new EPinStatsResponse.Counts(c[1][0], c[1][1], c[1][2], c[1][3]));
    }

    public EPinPageResponse listForAssociate(UUID me, EPinStatus status, int page, int size) {
        Page<EPin> result = epinRepository.searchForAssociate(me, status, PageRequest.of(page, size));
        List<EPinResponse> epins = result.getContent().stream().map(this::toResponse).toList();
        return new EPinPageResponse(epins, page, size, result.getTotalElements());
    }

    // Redeem: lock the pin, run the status/expiry guards, then mark it USED and record the event.
    // ACTIVATION additionally flips the target PENDING -> ACTIVE via a conditional UPDATE; if the
    // associate is no longer PENDING the throw rolls back the pin write and event in this transaction.
    // TOPUP never touches the Associate row.
    @Transactional
    public EPinResponse redeem(UUID id, RedeemEPinRequest request, UUID actorId) {
        EPin epin = epinRepository.findByIdForUpdate(id)
            .orElseThrow(() -> new EPinNotFoundException(id));

        if (epin.getStatus() == EPinStatus.USED) {
            throw new EPinAlreadyRedeemedException(id);
        }

        if (epin.getStatus() == EPinStatus.BLOCKED) {
            throw new EPinBlockedException(id);
        }

        if (epin.isExpiredAt(clock.instant())) {
            throw new EPinExpiredException(id);
        }

        Associate target = associateRepository.findById(request.associateId())
            .orElseThrow(() -> new AssociateNotFoundException(request.associateId()));
        boolean activates = request.redemptionType() == RedemptionType.ACTIVATION;
        if (activates && target.getStatus() != AssociateStatus.PENDING) {
            throw new AssociateNotPendingException(target.getId());
        }

        UUID holder = epin.getAllocatedTo();
        if (activates) {
            activateOrThrow(target.getId());
        }
        epin.setStatus(EPinStatus.USED);
        epin.setRedeemedTo(request.associateId());
        epin.setRedeemedBy(actorId);
        epin.setRedeemedAt(clock.instant());
        epin.setRedemptionType(request.redemptionType());
        epin.setLinkedEntityId(request.linkedEntityId());
        epinRepository.save(epin);
        recordEvent(id, EPinEventType.REDEEMED, actorId, holder, request.associateId(), null);

        return toResponse(epin);
    }

    @Transactional
    public EPinResponse block(UUID id, String reason, UUID actorId) {
        EPin epin = epinRepository.findByIdForUpdate(id).orElseThrow(() -> new EPinNotFoundException(id));
        if (epin.getStatus() == EPinStatus.USED || epin.getStatus() == EPinStatus.BLOCKED) {
            throw new EPinInvalidStateException("Cannot block an e-PIN in status " + epin.getStatus() + ": " + id);
        }
        epin.setStatus(EPinStatus.BLOCKED);
        epin.setBlockedBy(actorId);
        epin.setBlockedAt(clock.instant());
        epin.setBlockReason(reason);
        epinRepository.save(epin);
        recordEvent(id, EPinEventType.BLOCKED, actorId, epin.getAllocatedTo(), null, reason);
        return toResponse(epin);
    }

    @Transactional
    public EPinResponse unblock(UUID id, UUID actorId) {
        EPin epin = epinRepository.findByIdForUpdate(id).orElseThrow(() -> new EPinNotFoundException(id));
        if (epin.getStatus() != EPinStatus.BLOCKED) {
            throw new EPinInvalidStateException("E-PIN is not blocked: " + id);
        }
        epin.setStatus(epin.getAllocatedTo() != null ? EPinStatus.ALLOCATED : EPinStatus.UNUSED);
        epin.setBlockedBy(null);
        epin.setBlockedAt(null);
        epin.setBlockReason(null);
        epinRepository.save(epin);
        recordEvent(id, EPinEventType.UNBLOCKED, actorId, null, epin.getAllocatedTo(), null);
        return toResponse(epin);
    }

    public List<EPinEventResponse> events(UUID id) {
        if (!epinRepository.existsById(id)) {
            throw new EPinNotFoundException(id);
        }
        return epinEventRepository.findByEpinIdOrderByAtAscIdAsc(id).stream().map(EPinEventResponse::from).toList();
    }

    @Transactional
    public AllocateEPinResponse allocate(AllocateEPinRequest request, UUID actorId) {
        Associate recipient = associateRepository.findById(request.associateId())
            .orElseThrow(() -> new AssociateNotFoundException(request.associateId()));
        if (recipient.getStatus() != AssociateStatus.ACTIVE) {
            throw new AssociateNotActiveException(recipient.getId());
        }

        Instant now = clock.instant();
        List<EPin> pool = epinRepository.findAllocatable(now, request.pinType(), request.batchId(), PageRequest.of(0, request.count()));
        if (pool.size() < request.count()) {
            throw new EPinInsufficientPoolException(request.count(), pool.size());
        }

        List<AllocateEPinResponse.Item> items = new ArrayList<>();
        for (EPin epin : pool) {
            epin.setStatus(EPinStatus.ALLOCATED);
            epin.setAllocatedTo(recipient.getId());
            epin.setAllocatedBy(actorId);
            epin.setAllocatedAt(now);
            epinRepository.save(epin);
            recordEvent(epin.getId(), EPinEventType.ALLOCATED, actorId, null, recipient.getId(), null);
            items.add(new AllocateEPinResponse.Item(epin.getId(), epin.getCode()));
        }
        return new AllocateEPinResponse(recipient.getId(), items.size(), items);
    }

    // Shared by redeemOwn and transfer: lock the pin, then require it be held by the caller.
    // Missing and not-held both surface as EPinNotOwnedException (404) so ids don't leak.
    private EPin loadHeldPin(UUID epinId, UUID callerId) {
        EPin epin = epinRepository.findByIdForUpdate(epinId)
            .orElseThrow(() -> new EPinNotOwnedException(epinId));
        if (!callerId.equals(epin.getAllocatedTo())) {
            throw new EPinNotOwnedException(epinId);
        }
        if (epin.getStatus() == EPinStatus.USED) {
            throw new EPinAlreadyRedeemedException(epinId);
        }
        if (epin.getStatus() == EPinStatus.BLOCKED) {
            throw new EPinBlockedException(epinId);
        }
        if (epin.isExpiredAt(clock.instant())) {
            throw new EPinExpiredException(epinId);
        }
        return epin;
    }

    @Transactional
    public EPinResponse redeemOwn(UUID epinId, String userId, UUID callerId) {
        EPin epin = loadHeldPin(epinId, callerId);

        Associate target = associateRepository.findByUserId(userId)
            .orElseThrow(() -> new AssociateNotFoundException(userId));
        // findSelfAndDownline includes the caller, so exclude self explicitly. A target outside
        // the caller's downline is reported as not-found, same as an unknown userId (no leak).
        if (target.getId().equals(callerId) || !associateRepository.findSelfAndDownline(callerId).contains(target.getId())) {
            throw new AssociateNotFoundException(userId);
        }
        if (target.getStatus() != AssociateStatus.PENDING) {
            throw new AssociateNotPendingException(target.getId());
        }

        activateOrThrow(target.getId());
        epin.setStatus(EPinStatus.USED);
        epin.setRedeemedTo(target.getId());
        epin.setRedeemedBy(callerId);
        epin.setRedeemedAt(clock.instant());
        epin.setRedemptionType(RedemptionType.ACTIVATION);
        epinRepository.save(epin);
        recordEvent(epinId, EPinEventType.REDEEMED, callerId, callerId, target.getId(), null);
        return toResponse(epin);
    }

    // Associate Join screen: create the member under the sponsor's chosen leg and activate them with
    // a held REGISTRATION pin, all in one transaction (any failure rolls back member + pin).
    @Transactional
    public JoinEPinResponse join(UUID epinId, JoinEPinRequest req, UUID callerId) {
        EPin epin = loadHeldPin(epinId, callerId);
        if (epin.getPinType() != EPinType.REGISTRATION) {
            throw new EPinInvalidStateException("Only a REGISTRATION e-PIN can register a member: " + epinId);
        }

        Associate sponsor = associateRepository.findByUserId(req.sponsorUserId())
            .orElseThrow(() -> new AssociateNotFoundException(req.sponsorUserId()));
        // Sponsor must be me or in my downline; anything else is reported as not-found (no leak).
        if (!associateRepository.findSelfAndDownline(callerId).contains(sponsor.getId())) {
            throw new AssociateNotFoundException(req.sponsorUserId());
        }
        provisioningService.assertIdentityUnique(req);
        Associate parent;
        if (req.placementUserId() != null && !req.placementUserId().isBlank()) {
            // Explicit placement must be me or in my downline (no leak); createPending rejects an occupied slot.
            String placementUserId = req.placementUserId().trim();
            parent = associateRepository.findByUserId(placementUserId)
                .orElseThrow(() -> new AssociateNotFoundException(placementUserId));
            if (!associateRepository.findSelfAndDownline(callerId).contains(parent.getId())) {
                throw new AssociateNotFoundException(placementUserId);
            }
        } else {
            parent = provisioningService.findFreeSlotParent(sponsor, req.position());
        }

        String email = req.email() == null || req.email().isBlank() ? null : req.email().trim();
        Associate member = provisioningService.createPending(req.name().trim(), email, req.phone(),
            sponsor.getId(), parent.getId(), req.position());
        provisioningService.applyProfile(member, req);
        String transactionPassword = provisioningService.assignGeneratedTransactionPassword(member);
        associateRepository.save(member);

        activateOrThrow(member.getId());
        // After the activation UPDATE: its clearAutomatically would drop a still-unflushed insert.
        if (req.nomineeName() != null && !req.nomineeName().isBlank()) {
            AssociateNominee nominee = new AssociateNominee();
            nominee.setId(UUID.randomUUID());
            nominee.setAssociateId(member.getId());
            nominee.setNomineeName(req.nomineeName().trim());
            nominee.setRelation(req.nomineeRelation());
            nominee.setUpdatedAt(clock.instant());
            nomineeRepository.save(nominee);
        }
        epin.setStatus(EPinStatus.USED);
        epin.setRedeemedTo(member.getId());
        epin.setRedeemedBy(callerId);
        epin.setRedeemedAt(clock.instant());
        epin.setRedemptionType(RedemptionType.ACTIVATION);
        epinRepository.save(epin);
        recordEvent(epinId, EPinEventType.REDEEMED, callerId, callerId, member.getId(), null);
        return new JoinEPinResponse(member.getUserId(), member.getName(), member.getTemporaryPassword(), transactionPassword);
    }

    // How long after an e-Pin Join the joiner may still add the new member's photo from the
    // Congratulations card. After that the member sets their own photo in My Account.
    static final java.time.Duration JOINED_PHOTO_WINDOW = java.time.Duration.ofMinutes(30);

    // The member a pin registered, for the joiner's "add photo" on the Congratulations card. A pin the
    // caller did not use to register someone reads as not-found (no leak), like every other pin lookup.
    @Transactional(readOnly = true)
    public UUID joinedMemberForPhoto(UUID epinId, UUID callerId) {
        EPin epin = epinRepository.findById(epinId).orElseThrow(() -> new EPinNotOwnedException(epinId));
        if (epin.getStatus() != EPinStatus.USED || epin.getRedemptionType() != RedemptionType.ACTIVATION
                || !callerId.equals(epin.getRedeemedBy()) || epin.getRedeemedTo() == null || epin.getRedeemedAt() == null) {
            throw new EPinNotOwnedException(epinId);
        }
        if (clock.instant().isAfter(epin.getRedeemedAt().plus(JOINED_PHOTO_WINDOW))) {
            throw new EPinInvalidStateException("The photo can only be added right after joining: " + epinId);
        }
        return epin.getRedeemedTo();
    }

    // Conditional PENDING -> ACTIVE flip: 0 rows means a concurrent activation or an admin status
    // change got there first. Runs before the pin is mutated because clearAutomatically detaches
    // the (already-loaded) pin entity; the throw rolls the whole transaction back.
    private void activateOrThrow(UUID associateId) {
        if (associateRepository.activateIfPending(associateId) == 0) {
            throw new AssociateNotPendingException(associateId);
        }
        associateStatusCache.evict(associateId);
    }

    @Transactional
    public EPinResponse transfer(UUID epinId, String toUserId, UUID callerId) {
        EPin epin = loadHeldPin(epinId, callerId);

        Associate to = associateRepository.findByUserId(toUserId)
            .orElseThrow(() -> new AssociateNotFoundException(toUserId));
        if (to.getId().equals(callerId)) {
            throw new EPinInvalidStateException("Cannot transfer an e-PIN to yourself: " + epinId);
        }
        if (to.getStatus() != AssociateStatus.ACTIVE) {
            throw new AssociateNotActiveException(to.getId());
        }

        epin.setAllocatedTo(to.getId());
        epinRepository.save(epin);
        recordEvent(epinId, EPinEventType.TRANSFERRED, callerId, callerId, to.getId(), null);
        return toResponse(epin);
    }

    public EPinRowPage<EPinUnusedRow> unused(UUID me, EPinType type, String q, boolean maskCode, int page, int size) {
        Page<EPin> result = epinRepository.searchUnused(me, type, q, clock.instant(), PageRequest.of(page, size));
        // ponytail: one event lookup per row (N+1, size capped at 100); batch the query if lists get hot.
        List<EPinUnusedRow> rows = result.getContent().stream().map(e -> {
            EPinEvent ev = lastTransferTo(e.getId(), me);
            return new EPinUnusedRow(e.getId(), maskCode ? "xxxxxxxxxxxx" : e.getCode(), e.getPinType(),
                e.getPinValue(), ev != null ? ev.getAt() : e.getAllocatedAt(), transferBy(ev));
        }).toList();
        return new EPinRowPage<>(rows, page, size, result.getTotalElements());
    }

    public EPinRowPage<EPinUsedRow> used(UUID me, EPinType type, String q, int page, int size) {
        Page<EPin> result = epinRepository.searchUsed(me, type, q, PageRequest.of(page, size));
        List<EPinUsedRow> rows = result.getContent().stream().map(e -> {
            EPinEvent ev = lastTransferTo(e.getId(), me);
            Associate usedBy = e.getRedeemedTo() == null ? null
                : associateRepository.findById(e.getRedeemedTo()).orElse(null);
            return new EPinUsedRow(e.getId(), e.getCode(), e.getPinType(), e.getPinValue(),
                ev != null ? ev.getAt() : e.getAllocatedAt(), e.getRedeemedAt(),
                usedBy == null ? null : usedBy.getUserId(), usedBy == null ? null : usedBy.getName());
        }).toList();
        return new EPinRowPage<>(rows, page, size, result.getTotalElements());
    }

    private EPinEvent lastTransferTo(UUID epinId, UUID me) {
        return epinEventRepository.findFirstByEpinIdAndEventTypeInAndToAssociateIdOrderByAtDesc(
            epinId, Set.of(EPinEventType.ALLOCATED, EPinEventType.TRANSFERRED), me).orElse(null);
    }

    private String transferBy(EPinEvent ev) {
        if (ev == null || ev.getFromAssociateId() == null) return "Company";
        return associateRepository.findById(ev.getFromAssociateId()).map(Associate::getUserId).orElse("Company");
    }

    public EPinRecipientResponse recipient(String userId, UUID callerId) {
        Associate a = associateRepository.findByUserId(userId)
            .orElseThrow(() -> new AssociateNotFoundException(userId));
        return new EPinRecipientResponse(a.getUserId(), a.getName());
    }

    // All-or-nothing: the oldest `count` live pins I hold (optionally of one type) are locked and
    // moved to the recipient in one transaction; fewer than `count` held means nothing moves.
    @Transactional
    public BulkTransferEPinResponse transferBulk(BulkTransferEPinRequest request, UUID callerId) {
        Associate to = associateRepository.findByUserId(request.toUserId())
            .orElseThrow(() -> new AssociateNotFoundException(request.toUserId()));
        if (to.getId().equals(callerId)) {
            throw new EPinInvalidStateException("Cannot transfer e-PINs to yourself");
        }
        if (to.getStatus() != AssociateStatus.ACTIVE) {
            throw new AssociateNotActiveException(to.getId());
        }
        List<EPin> pins = epinRepository.findHeldForUpdate(callerId, request.pinType(), clock.instant(),
            PageRequest.of(0, request.count()));
        if (pins.size() < request.count()) {
            throw new EPinInsufficientPoolException(request.count(), pins.size());
        }
        for (EPin epin : pins) {
            epin.setAllocatedTo(to.getId());
            epinRepository.save(epin);
            recordEvent(epin.getId(), EPinEventType.TRANSFERRED, callerId, callerId, to.getId(), null);
        }
        return new BulkTransferEPinResponse(pins.size(), to.getUserId(), to.getName());
    }

    private void recordEvent(UUID epinId, EPinEventType type, UUID actorId, UUID from, UUID to, String note) {
        epinEventRepository.save(EPinEvent.of(epinId, type, actorId, from, to, clock.instant(), note));
    }

    private EPinResponse toResponse(EPin epin) {
        boolean live = epin.getStatus() == EPinStatus.UNUSED || epin.getStatus() == EPinStatus.ALLOCATED;
        return new EPinResponse(
            epin.getId(), epin.getCode(), epin.getBatchId(), epin.getStatus(), epin.getPinType(),
            epin.getGeneratedBy(), epin.getGeneratedAt(), epin.getExpiresAt(),
            epin.getAllocatedTo(), epin.getAllocatedBy(), epin.getAllocatedAt(),
            epin.getRedeemedTo(), epin.getRedeemedBy(), epin.getRedeemedAt(),
            epin.getRedemptionType(), epin.getLinkedEntityId(),
            epin.getBlockedBy(), epin.getBlockedAt(), epin.getBlockReason(),
            live && epin.isExpiredAt(clock.instant()));
    }
}
