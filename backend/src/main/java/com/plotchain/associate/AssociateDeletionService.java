package com.plotchain.associate;

import com.plotchain.adminuser.AdminUserException;
import com.plotchain.company.SettingsAuditService;
import com.plotchain.epin.EPinEvent;
import com.plotchain.epin.EPinEventRepository;
import com.plotchain.epin.EPinEventType;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.time.Clock;
import java.util.Collection;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

// Admin "Delete associate": only an ASSOCIATE with no business and nobody under them (placed or
// sponsored). Permanent: profile rows go with them, the pin they joined with goes back to whoever
// held it, and their e-Pin history stays with the actor cleared.
@Service
public class AssociateDeletionService {

    // Reason -> correlated "this associate has it" condition on associate alias a. Used both for the
    // per-associate reasons and, negated, for the whole-page "deletable" flag, so they can't drift.
    // Leg volume is written for every associate at each cycle refresh, so only non-zero rows count.
    static final Map<String, String> BLOCKERS = new LinkedHashMap<>();
    static {
        BLOCKERS.put("has associates under them",
            "EXISTS (SELECT 1 FROM associate c WHERE c.parent_id = a.id OR c.sponsor_id = a.id)");
        BLOCKERS.put("has a plot booking",
            "EXISTS (SELECT 1 FROM plot_booking b WHERE b.associate_id = a.id OR b.sponsor_id = a.id OR b.buyer_associate_id = a.id)");
        BLOCKERS.put("has a sale",
            "EXISTS (SELECT 1 FROM sale s WHERE s.associate_id = a.id OR s.sponsor_id = a.id OR s.buyer_associate_id = a.id)");
        BLOCKERS.put("has income or wallet money",
            "(EXISTS (SELECT 1 FROM ledger_entry l WHERE l.associate_id = a.id)"
                + " OR EXISTS (SELECT 1 FROM wallet w WHERE w.associate_id = a.id)"
                + " OR EXISTS (SELECT 1 FROM withdrawal_request r WHERE r.associate_id = a.id)"
                + " OR EXISTS (SELECT 1 FROM advance_loan al WHERE al.associate_id = a.id)"
                + " OR EXISTS (SELECT 1 FROM expense x WHERE x.source_associate_id = a.id))");
        BLOCKERS.put("has business volume",
            "EXISTS (SELECT 1 FROM leg_volume v WHERE v.associate_id = a.id AND (v.left_leg_volume <> 0"
                + " OR v.right_leg_volume <> 0 OR v.carried_forward_left <> 0 OR v.carried_forward_right <> 0))");
        BLOCKERS.put("holds e-Pins",
            "EXISTS (SELECT 1 FROM epin p WHERE (p.allocated_to = a.id AND p.status IN ('ALLOCATED','BLOCKED'))"
                + " OR (p.redeemed_to = a.id AND p.redemption_type <> 'ACTIVATION'))");
        BLOCKERS.put("has support tickets",
            "EXISTS (SELECT 1 FROM support_ticket t WHERE t.associate_id = a.id)");
    }

    private final AssociateRepository associateRepository;
    private final JdbcTemplate jdbc;
    private final NamedParameterJdbcTemplate named;
    private final EPinEventRepository epinEventRepository;
    private final SettingsAuditService auditService;
    private final AssociateStatusCache statusCache;
    private final Clock clock;

    public AssociateDeletionService(AssociateRepository associateRepository, JdbcTemplate jdbc,
        EPinEventRepository epinEventRepository, SettingsAuditService auditService,
        AssociateStatusCache statusCache, Clock clock) {
        this.associateRepository = associateRepository;
        this.jdbc = jdbc;
        this.named = new NamedParameterJdbcTemplate(jdbc);
        this.epinEventRepository = epinEventRepository;
        this.auditService = auditService;
        this.statusCache = statusCache;
        this.clock = clock;
    }

    // Why this associate can't be deleted; empty = deletable.
    public List<String> blockers(UUID id) {
        return BLOCKERS.entrySet().stream()
            .filter(b -> Boolean.TRUE.equals(jdbc.queryForObject(
                "SELECT COUNT(*) > 0 FROM associate a WHERE a.id = ? AND " + b.getValue(), Boolean.class, id)))
            .map(Map.Entry::getKey)
            .toList();
    }

    // The ids among these that are ASSOCIATEs with no blocker (one query for a directory page).
    public Set<UUID> deletable(Collection<UUID> ids) {
        if (ids.isEmpty()) {
            return Set.of();
        }
        String sql = "SELECT a.id FROM associate a WHERE a.id IN (:ids) AND a.role = 'ASSOCIATE' AND "
            + BLOCKERS.values().stream().map(c -> "NOT " + c).collect(Collectors.joining(" AND "));
        return new HashSet<>(named.queryForList(sql, new MapSqlParameterSource("ids", ids), UUID.class));
    }

    @Transactional
    public void delete(UUID id, UUID actorId, AssociateRole actorRole) {
        if (actorRole != AssociateRole.ADMIN) {
            throw new AdminUserException(HttpStatus.FORBIDDEN, "Only an admin can delete associates");
        }
        // Row lock, then re-check: a join under this associate after the list loaded is caught here.
        // ponytail: sponsor_id has no FK, so a join that commits between this check and the delete
        // could still point at a deleted sponsor; tiny window at this scale, an FK would close it.
        Associate associate = associateRepository.findByIdForUpdate(id)
            .filter(a -> a.getRole() == AssociateRole.ASSOCIATE)
            .orElseThrow(() -> new AssociateNotFoundException(id));
        List<String> reasons = blockers(id);
        if (!reasons.isEmpty()) {
            throw new AdminUserException(HttpStatus.CONFLICT,
                associate.getUserId() + " cannot be deleted: " + String.join(", ", reasons));
        }

        returnJoinPins(id, actorId);
        // Keep e-Pin history; just stop it pointing at the deleted associate.
        jdbc.update("UPDATE epin_event SET actor_id = NULL WHERE actor_id = ?", id);
        jdbc.update("UPDATE epin SET allocated_by = NULL WHERE allocated_by = ?", id);
        // Only spent pins are left here (held ALLOCATED/BLOCKED ones block the delete).
        jdbc.update("UPDATE epin SET allocated_to = NULL WHERE allocated_to = ?", id);
        jdbc.update("UPDATE epin SET redeemed_by = NULL WHERE redeemed_by = ?", id);
        jdbc.update("UPDATE epin SET blocked_by = NULL WHERE blocked_by = ?", id);
        for (String table : List.of("leg_volume", "associate_kyc_document", "associate_bank_details",
            "associate_nominee", "associate_photo")) {
            jdbc.update("DELETE FROM " + table + " WHERE associate_id = ?", id);
        }
        try {
            associateRepository.delete(associate);
            associateRepository.flush();
        } catch (DataIntegrityViolationException e) {
            throw new AdminUserException(HttpStatus.CONFLICT,
                associate.getUserId() + " has linked records and cannot be deleted; suspend instead");
        }
        // After commit, so a concurrent request can't re-cache the row before it is gone.
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                statusCache.evict(id);
            }
        });
        auditService.record("ASSOCIATE", "Deleted associate " + associate.getUserId() + " " + associate.getName(),
            Map.of("deleted", id.toString(), "userId", associate.getUserId()), actorId);
    }

    // The pin that activated them goes back to whoever held it (ALLOCATED to that associate), or to
    // the unused pool when nobody did (admin redeemed it straight from the pool).
    private void returnJoinPins(UUID id, UUID actorId) {
        List<Map<String, Object>> pins = jdbc.queryForList(
            "SELECT id, allocated_to FROM epin WHERE redeemed_to = ? AND redemption_type = 'ACTIVATION'", id);
        for (Map<String, Object> pin : pins) {
            UUID pinId = (UUID) pin.get("id");
            UUID holder = (UUID) pin.get("allocated_to");
            if (id.equals(holder)) {
                holder = null;
            }
            jdbc.update("UPDATE epin SET status = ?, allocated_to = ?, redeemed_to = NULL, redeemed_by = NULL,"
                + " redeemed_at = NULL, redemption_type = NULL, linked_entity_id = NULL WHERE id = ?",
                holder == null ? "UNUSED" : "ALLOCATED", holder, pinId);
            epinEventRepository.save(EPinEvent.of(pinId, EPinEventType.RETURNED, actorId, id, holder,
                clock.instant(), "Associate deleted"));
        }
    }
}
