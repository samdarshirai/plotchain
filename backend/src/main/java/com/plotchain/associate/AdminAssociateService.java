package com.plotchain.associate;

import com.plotchain.epin.EPinDuplicateIdentityException;
import com.plotchain.epin.EPinRepository;

import com.plotchain.company.SettingsAuditService;
import com.plotchain.cycle.Cycle;
import com.plotchain.cycle.CycleRepository;
import com.plotchain.cycle.CycleStatus;
import com.plotchain.income.DesignationService;
import com.plotchain.legvolume.LegVolume;
import com.plotchain.legvolume.LegVolumeRepository;
import org.springframework.data.domain.Page;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

@Service
public class AdminAssociateService {

    private final AssociateRepository associateRepository;
    private final DesignationService designationService;
    private final CycleRepository cycleRepository;
    private final LegVolumeRepository legVolumeRepository;
    private final PasswordEncoder passwordEncoder;
    private final SettingsAuditService settingsAuditService;
    private final AssociateStatusCache associateStatusCache;
    private final AssociateBankDetailsService bankDetailsService;
    private final AssociateNomineeService nomineeService;
    private final EPinRepository epinRepository;

    public AdminAssociateService(
        AssociateRepository associateRepository,
        DesignationService designationService,
        CycleRepository cycleRepository,
        LegVolumeRepository legVolumeRepository,
        PasswordEncoder passwordEncoder,
        SettingsAuditService settingsAuditService,
        AssociateStatusCache associateStatusCache,
        AssociateBankDetailsService bankDetailsService,
        AssociateNomineeService nomineeService,
        EPinRepository epinRepository
    ) {
        this.epinRepository = epinRepository;
        this.associateRepository = associateRepository;
        this.designationService = designationService;
        this.cycleRepository = cycleRepository;
        this.legVolumeRepository = legVolumeRepository;
        this.passwordEncoder = passwordEncoder;
        this.settingsAuditService = settingsAuditService;
        this.associateStatusCache = associateStatusCache;
        this.bankDetailsService = bankDetailsService;
        this.nomineeService = nomineeService;
    }

    private static PageRequest pageRequest(int page, int size, boolean newestFirst) {
        Sort sort = newestFirst ? Sort.by(Sort.Order.desc("joinedAt"), Sort.Order.asc("userId")) : Sort.by("userId");
        return PageRequest.of(page, size, sort);
    }

    public AdminAssociatePageResponse list(String search, UUID rankId, KycStatus kycStatus, KycStatus excludeKycStatus,
                                            AssociateStatus status, LocalDate joinedFrom, LocalDate joinedTo,
                                            boolean newestFirst, String leg, int page, int size) {
        return list(search, rankId, kycStatus, excludeKycStatus, null, status, joinedFrom, joinedTo, newestFirst, leg, page, size);
    }

    // green: null = both columns, true = Green (>= 1100 joining e-PIN or moved by admin), false = Red.
    public AdminAssociatePageResponse list(String search, UUID rankId, KycStatus kycStatus, KycStatus excludeKycStatus,
                                            Boolean green, AssociateStatus status, LocalDate joinedFrom, LocalDate joinedTo,
                                            boolean newestFirst, String leg, int page, int size) {
        Instant joinedFromInstant = joinedFrom == null ? null : joinedFrom.atStartOfDay(ZoneOffset.UTC).toInstant();
        Instant joinedToExclusive = joinedTo == null
            ? null : joinedTo.plusDays(1).atStartOfDay(ZoneOffset.UTC).toInstant();
        String normalizedSearch = (search == null || search.isBlank()) ? null : search;

        Page<Associate> result = associateRepository.searchDirectory(
            normalizedSearch, rankId, kycStatus, excludeKycStatus, green, status, joinedFromInstant, joinedToExclusive,
            leg, pageRequest(page, size, newestFirst));

        List<AdminAssociateSummaryResponse> summaries = toSummaries(result.getContent());
        return new AdminAssociatePageResponse(summaries, page, size, result.getTotalElements());
    }

    // View Associate Downline: downline of the associate with userId rootUserId (blank = the
    // caller's own; admin callers pass callerId = null, blank = whole company). An associate may
    // only pick someone inside their own downline; anything else is a 404 so other trees don't leak.
    public AdminAssociatePageResponse listDownlineOf(UUID callerId, String rootUserId, String leg, int page, int size) {
        UUID rootId;
        if (rootUserId == null || rootUserId.isBlank()) {
            rootId = callerId != null ? callerId
                : associateRepository.findFirstByParentIdIsNullAndRole(AssociateRole.ASSOCIATE)
                    .map(Associate::getId).orElse(null);
            if (rootId == null) {
                return new AdminAssociatePageResponse(List.of(), page, size, 0);
            }
        } else {
            Associate root = associateRepository.findByUserId(rootUserId.trim())
                .orElseThrow(() -> new AssociateNotFoundException(rootUserId));
            if (callerId != null && !associateRepository.findSelfAndDownline(callerId).contains(root.getId())) {
                throw new AssociateNotFoundException(rootUserId);
            }
            rootId = root.getId();
        }
        AdminAssociatePageResponse rows = listDownlineUnmasked(rootId, null, null, null, null, null, null, null, false, leg, false, false, page, size);
        return callerId == null ? rows : maskPhoneUnlessSponsored(callerId, rows);
    }

    // An associate sees mobile numbers only of associates they sponsored directly.
    private AdminAssociatePageResponse maskPhoneUnlessSponsored(UUID callerId, AdminAssociatePageResponse page) {
        Set<UUID> sponsored = associateRepository.findBySponsorId(callerId).stream()
            .map(Associate::getId).collect(Collectors.toSet());
        List<AdminAssociateSummaryResponse> rows = page.associates().stream()
            .map(r -> sponsored.contains(r.id()) ? r : new AdminAssociateSummaryResponse(
                r.id(), r.userId(), r.name(), r.designation(), r.kycStatus(), r.status(), r.joinedAt(),
                r.lastActiveAt(), r.sponsorUserId(), r.sponsorName(), r.position(), r.role(), r.loginPassword(),
                r.transactionPassword(), null, r.email(), r.activatedAt(), r.plotBuyer(), r.parentUserId(), r.green()))
            .toList();
        return new AdminAssociatePageResponse(rows, page.page(), page.size(), page.totalElements());
    }

    // My Team: same filters as list(), scoped to callerId's downline (self excluded, any depth).
    public AdminAssociatePageResponse listDownline(UUID callerId, String search, KycStatus kycStatus,
                                                    KycStatus excludeKycStatus, AssociateStatus status,
                                                    LocalDate joinedFrom, LocalDate joinedTo,
                                                    boolean newestFirst, String leg, boolean sponsoredOnly,
                                                    boolean includeSelf, int page, int size) {
        return listDownline(callerId, search, kycStatus, excludeKycStatus, null, status, joinedFrom, joinedTo,
            newestFirst, leg, sponsoredOnly, includeSelf, page, size);
    }

    public AdminAssociatePageResponse listDownline(UUID callerId, String search, KycStatus kycStatus,
                                                    KycStatus excludeKycStatus, Boolean green, AssociateStatus status,
                                                    LocalDate joinedFrom, LocalDate joinedTo,
                                                    boolean newestFirst, String leg, boolean sponsoredOnly,
                                                    boolean includeSelf, int page, int size) {
        return maskPhoneUnlessSponsored(callerId, listDownlineUnmasked(callerId, search, kycStatus, excludeKycStatus,
            green, status, joinedFrom, joinedTo, newestFirst, leg, sponsoredOnly, includeSelf, page, size));
    }

    private AdminAssociatePageResponse listDownlineUnmasked(UUID callerId, String search, KycStatus kycStatus,
                                                    KycStatus excludeKycStatus, Boolean green, AssociateStatus status,
                                                    LocalDate joinedFrom, LocalDate joinedTo,
                                                    boolean newestFirst, String leg, boolean sponsoredOnly,
                                                    boolean includeSelf, int page, int size) {
        AdminAssociatePageResponse downline = listDownlineExcludingSelf(callerId, search, kycStatus, excludeKycStatus,
            green, status, joinedFrom, joinedTo, newestFirst, leg, sponsoredOnly, page, size);
        // All Associates tab: the caller is row #1. ponytail: only on an unfiltered first page, so
        // a search/status/date filter hides self; add self to the filtered query if that matters.
        boolean unfiltered = (search == null || search.isBlank()) && kycStatus == null && excludeKycStatus == null && green == null
            && status == null && joinedFrom == null && joinedTo == null;
        if (!includeSelf || !unfiltered || leg != null || sponsoredOnly || page != 0) {
            return downline;
        }
        List<AdminAssociateSummaryResponse> rows = new java.util.ArrayList<>(toSummaries(List.of(findOrThrow(callerId))));
        rows.addAll(downline.associates());
        return new AdminAssociatePageResponse(rows, page, size, downline.totalElements() + 1);
    }

    private AdminAssociatePageResponse listDownlineExcludingSelf(UUID callerId, String search, KycStatus kycStatus,
                                                    KycStatus excludeKycStatus, Boolean green, AssociateStatus status,
                                                    LocalDate joinedFrom, LocalDate joinedTo,
                                                    boolean newestFirst, String leg, boolean sponsoredOnly,
                                                    int page, int size) {
        // sponsoredOnly: only associates the caller sponsored directly (sponsor_id = caller).
        // leg L/R: only the caller's child on that side and everything beneath it.
        List<UUID> ids = sponsoredOnly
            ? associateRepository.findBySponsorId(callerId).stream().map(Associate::getId).toList()
            : leg == null
            ? associateRepository.findSelfAndDownline(callerId).stream().filter(id -> !id.equals(callerId)).toList()
            : associateRepository.findByParentId(callerId).stream()
                .filter(c -> leg.equals(c.getPosition()))
                .flatMap(c -> associateRepository.findSelfAndDownline(c.getId()).stream()).toList();
        if (ids.isEmpty()) {
            return new AdminAssociatePageResponse(List.of(), page, size, 0);
        }
        Instant joinedFromInstant = joinedFrom == null ? null : joinedFrom.atStartOfDay(ZoneOffset.UTC).toInstant();
        Instant joinedToExclusive = joinedTo == null
            ? null : joinedTo.plusDays(1).atStartOfDay(ZoneOffset.UTC).toInstant();
        String normalizedSearch = (search == null || search.isBlank()) ? null : search;

        Page<Associate> result = associateRepository.searchWithinIds(
            ids, normalizedSearch, kycStatus, excludeKycStatus, green, status, joinedFromInstant, joinedToExclusive,
            pageRequest(page, size, newestFirst));

        List<AdminAssociateSummaryResponse> summaries = toSummaries(result.getContent());
        return new AdminAssociatePageResponse(summaries, page, size, result.getTotalElements());
    }

    public AdminAssociateDetailResponse get(UUID id) {
        return toDetail(findOrThrow(id));
    }

    @Transactional
    public AssociateProfileResponse updateProfile(UUID id, AdminUpdateAssociateProfileRequest r, UUID actorId, AssociateRole actorRole) {
        Associate a = findOrThrow(id);
        if (actorRole == AssociateRole.MANAGER) {
            requireManagerSafeProfile(a, r);
            a.setPhone(r.phone());
            a.setEmail(r.email());
            a.setAddress(r.address());
            a.setState(r.state());
            a.setDistrict(r.district());
            a.setPostalCode(r.postalCode());
            associateRepository.save(a);
            audit(a, "profile", actorId);
            return AssociateProfileResponse.from(a);
        }
        if (r.phone() != null && !r.phone().equals(a.getPhone()) && associateRepository.existsByPhone(r.phone())) {
            throw new PhoneAlreadyRegisteredException(r.phone());
        }
        if (!r.panNumber().equals(a.getPanNumber()) && associateRepository.existsByPanNumber(r.panNumber())) {
            throw new EPinDuplicateIdentityException("PAN_TAKEN");
        }
        if (!r.aadhaarNumber().equals(a.getAadhaarNumber()) && associateRepository.existsByAadhaarNumber(r.aadhaarNumber())) {
            throw new EPinDuplicateIdentityException("AADHAAR_TAKEN");
        }
        a.setName(r.name());
        a.setPanNumber(r.panNumber());
        a.setAadhaarNumber(r.aadhaarNumber());
        a.setPhone(r.phone());
        a.setEmail(r.email());
        a.setAddress(r.address());
        a.setFatherHusbandName(r.fatherHusbandName());
        a.setDateOfBirth(r.dateOfBirth());
        a.setGender(r.gender());
        a.setMaritalStatus(r.maritalStatus());
        a.setState(r.state());
        a.setDistrict(r.district());
        a.setPostalCode(r.postalCode());
        associateRepository.save(a);
        audit(a, "profile", actorId);
        return AssociateProfileResponse.from(a);
    }

    @Transactional
    public AssociateBankDetailsResponse updateBankDetails(UUID id, UpdateAssociateBankDetailsRequest r, UUID actorId) {
        AssociateBankDetailsResponse res = bankDetailsService.updateBankDetails(id, r);
        audit(findOrThrow(id), "bank details", actorId);
        return res;
    }

    @Transactional
    public AssociateNomineeResponse updateNominee(UUID id, AdminUpdateAssociateNomineeRequest r, UUID actorId, AssociateRole actorRole) {
        if (actorRole == AssociateRole.MANAGER) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Managers cannot edit nominee details");
        }
        AssociateNomineeResponse res = nomineeService.updateNominee(id, r);
        audit(findOrThrow(id), "nominee", actorId);
        return res;
    }

    // Managers may change contact fields only; every identity field must come back unchanged.
    private void requireManagerSafeProfile(Associate a, AdminUpdateAssociateProfileRequest r) {
        if (!Objects.equals(r.name(), a.getName()) || !Objects.equals(r.panNumber(), a.getPanNumber())
            || !Objects.equals(r.aadhaarNumber(), a.getAadhaarNumber())
            || !Objects.equals(r.fatherHusbandName(), a.getFatherHusbandName())
            || !Objects.equals(r.dateOfBirth(), a.getDateOfBirth()) || !Objects.equals(r.gender(), a.getGender())
            || !Objects.equals(r.maritalStatus(), a.getMaritalStatus())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Managers can only edit contact details");
        }
        if (r.phone() != null && !r.phone().equals(a.getPhone()) && associateRepository.existsByPhone(r.phone())) {
            throw new PhoneAlreadyRegisteredException(r.phone());
        }
    }

    private void audit(Associate a, String what, UUID actorId) {
        settingsAuditService.record("ASSOCIATE", "Edited " + what + " of " + a.getUserId(),
            Map.of("associateId", a.getId().toString()), actorId);
    }

    @Transactional
    public AdminAssociateDetailResponse suspend(UUID id, UUID actorId) {
        Associate associate = findOrThrow(id);
        associate.setStatus(AssociateStatus.SUSPENDED);
        associateRepository.save(associate);
        evictStatusCacheAfterCommit(id);
        settingsAuditService.record("ASSOCIATE", "Suspended " + associate.getUserId(),
            Map.of("associateId", id.toString()), actorId);
        return toDetail(associate);
    }

    // Associate Directory "Move to Green": one-way Red -> Green; already green is a no-op.
    @Transactional
    public AdminAssociateDetailResponse markGreen(UUID id, UUID actorId) {
        Associate associate = findOrThrow(id);
        if (!associate.isGreen()) {
            associate.setGreen(true);
            associateRepository.save(associate);
            settingsAuditService.record("ASSOCIATE", "Moved " + associate.getUserId() + " to Green",
                Map.of("associateId", id.toString()), actorId);
        }
        return toDetail(associate);
    }

    @Transactional
    public AdminAssociateDetailResponse reactivate(UUID id, UUID actorId) {
        Associate associate = findOrThrow(id);
        // Known gap (epin-blog-extension spec, Review Focus 7): reactivating a suspended
        // associate who was PENDING sets ACTIVE and skips the activation e-PIN. Out of scope.
        associate.setStatus(AssociateStatus.ACTIVE);
        associateRepository.save(associate);
        evictStatusCacheAfterCommit(id);
        settingsAuditService.record("ASSOCIATE", "Reactivated " + associate.getUserId(),
            Map.of("associateId", id.toString()), actorId);
        return toDetail(associate);
    }

    @Transactional
    public ResetPasswordResponse resetPassword(UUID id, UUID actorId) {
        Associate associate = findOrThrow(id);
        String temporaryPassword = TemporaryPasswordGenerator.generate();
        associate.setPasswordHash(passwordEncoder.encode(temporaryPassword));
        associate.setLoginPasswordPlain(temporaryPassword);
        associate.setMustChangePassword(true);
        associateRepository.save(associate);
        settingsAuditService.record("ASSOCIATE", "Reset password for " + associate.getUserId(),
            Map.of("associateId", id.toString()), actorId);
        return new ResetPasswordResponse(temporaryPassword);
    }

    @Transactional
    public ResetPasswordResponse resetTransactionPassword(UUID id, UUID actorId) {
        Associate associate = findOrThrow(id);
        String transactionPassword = TemporaryPasswordGenerator.generate();
        associate.setTransactionPasswordHash(passwordEncoder.encode(transactionPassword));
        associate.setTransactionPasswordPlain(transactionPassword);
        associate.setTransactionPasswordFailedAttempts(0);
        associate.setTransactionPasswordLockedUntil(null);
        associateRepository.save(associate);
        settingsAuditService.record("ASSOCIATE", "Reset transaction password for " + associate.getUserId(),
            Map.of("associateId", id.toString()), actorId);
        return new ResetPasswordResponse(transactionPassword);
    }

    private void evictStatusCacheAfterCommit(UUID associateId) {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    associateStatusCache.evict(associateId);
                }
            });
        } else {
            associateStatusCache.evict(associateId);
        }
    }

    private Associate findOrThrow(UUID id) {
        return associateRepository.findByIdAndRole(id, AssociateRole.ASSOCIATE)
            .orElseThrow(() -> new AssociateNotFoundException(id));
    }

    // Sponsor userIds and designations resolved in one query each for the whole page (toDetail's
    // per-row lookups would be N+1 here).
    private List<AdminAssociateSummaryResponse> toSummaries(List<Associate> page) {
        Set<UUID> sponsorIds = page.stream().map(Associate::getSponsorId).filter(Objects::nonNull)
            .collect(Collectors.toSet());
        List<Associate> sponsors = associateRepository.findAllById(sponsorIds);
        Map<UUID, String> sponsorUserIds = sponsors.stream()
            .collect(Collectors.toMap(Associate::getId, Associate::getUserId));
        Map<UUID, String> sponsorNames = sponsors.stream()
            .filter(s -> s.getName() != null).collect(Collectors.toMap(Associate::getId, Associate::getName));
        Map<UUID, String> designations = designationService.designationsOf(page.stream().map(Associate::getId).toList());
        // Activation date = when the e-PIN that activated the associate was redeemed (no own column).
        Map<UUID, Instant> activatedAt = new java.util.HashMap<>();
        if (!page.isEmpty()) {
            for (Object[] row : epinRepository.findActivationTimes(page.stream().map(Associate::getId).toList())) {
                activatedAt.put((UUID) row[0], (Instant) row[1]);
            }
        }
        Set<UUID> plotBuyers = page.isEmpty() ? Set.of()
            : new java.util.HashSet<>(associateRepository.findPlotBuyerIds(page.stream().map(Associate::getId).toList()));
        Set<UUID> parentIds = page.stream().map(Associate::getParentId).filter(Objects::nonNull)
            .collect(Collectors.toSet());
        Map<UUID, String> parentUserIds = associateRepository.findAllById(parentIds).stream()
            .collect(Collectors.toMap(Associate::getId, Associate::getUserId));
        return page.stream().map(a -> toSummary(a, designations.get(a.getId()), sponsorUserIds.get(a.getSponsorId()), sponsorNames.get(a.getSponsorId()), activatedAt.get(a.getId()), plotBuyers.contains(a.getId()),
            parentUserIds.get(a.getParentId()))).toList();
    }

    private AdminAssociateSummaryResponse toSummary(Associate a, String designation, String sponsorUserId, String sponsorName, Instant activatedAt, boolean plotBuyer,
                                                    String parentUserId) {
        return new AdminAssociateSummaryResponse(
            a.getId(), a.getUserId(), a.getName(), designation,
            a.getKycStatus(), a.getStatus(), a.getJoinedAt(), a.getLastActiveAt(), sponsorUserId, sponsorName,
            a.getPosition(), a.getRole(), a.getLoginPasswordPlain(), a.getTransactionPasswordPlain(),
            a.getPhone(), a.getEmail(), activatedAt, plotBuyer,
            parentUserId, a.isGreen());
    }

    private AdminAssociateDetailResponse toDetail(Associate a) {
        Associate sponsor = a.getSponsorId() == null ? null : associateRepository.findById(a.getSponsorId()).orElse(null);
        Associate parent = a.getParentId() == null ? null : associateRepository.findById(a.getParentId()).orElse(null);

        // Same fix as DashboardService/TreeExplorerService: leg_volume rows are written only at
        // cycle CLOSE, so reading the OPEN cycle here was a structural no-op that always fell
        // through to zero. See docs/superpowers/plans/2026-08-18-dashboard-leg-volume-fixes.md.
        Optional<Cycle> latestClosedCycle = cycleRepository.findFirstByStatusOrderByPeriodStartDesc(CycleStatus.CLOSED);
        BigDecimal leftLegVolume = BigDecimal.ZERO;
        BigDecimal rightLegVolume = BigDecimal.ZERO;
        if (latestClosedCycle.isPresent()) {
            Optional<LegVolume> legVolume =
                legVolumeRepository.findByAssociateIdAndCycleId(a.getId(), latestClosedCycle.get().getId());
            leftLegVolume = legVolume.map(LegVolume::getLeftLegVolume).orElse(BigDecimal.ZERO);
            rightLegVolume = legVolume.map(LegVolume::getRightLegVolume).orElse(BigDecimal.ZERO);
        }

        return new AdminAssociateDetailResponse(
            a.getId(), a.getUserId(), a.getName(), a.getEmail(), a.getPhone(),
            designationService.designationOf(a.getId()), a.getKycStatus(), a.getStatus(),
            a.getJoinedAt(), a.getLastActiveAt(),
            a.getSponsorId(), sponsor == null ? null : sponsor.getUserId(),
            a.getParentId(), parent == null ? null : parent.getUserId(), a.getPosition(),
            associateRepository.countByParentId(a.getId()), associateRepository.countDownline(a.getId()),
            leftLegVolume, rightLegVolume,
            a.getLoginPasswordPlain(), a.getTransactionPasswordPlain());
    }
}
