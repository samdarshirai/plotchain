package com.plotchain.associate;

import com.plotchain.adminuser.AdminUserException;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

// Real H2 (MODE=PostgreSQL) + Flyway, so every FK and CHECK the delete touches is exercised.
@SpringBootTest
@ActiveProfiles("test")
class AssociateDeletionServiceTest {

    private static final UUID SILVER_RANK_ID = UUID.fromString("00000000-0000-0000-0000-000000000201");
    private static final UUID SEED_ADMIN = UUID.fromString("00000000-0000-0000-0000-000000000001");

    @Autowired AssociateDeletionService service;
    @Autowired AssociateRepository associateRepository;
    @Autowired JdbcTemplate jdbc;

    private final List<UUID> associates = new ArrayList<>();
    private final List<UUID> pins = new ArrayList<>();
    private UUID sponsor;
    private UUID member;
    private UUID joinPin;

    @BeforeEach
    void seedSponsorAndMember() {
        sponsor = seedAssociate(null, null, null);
        member = seedAssociate(sponsor, sponsor, "L");
        // The sponsor held the pin and used it to register the member (EPinService.join).
        joinPin = seedPin("USED", sponsor, member, "ACTIVATION");
    }

    @AfterEach
    void cleanUp() {
        for (UUID pin : pins) {
            jdbc.update("DELETE FROM epin_event WHERE epin_id = ?", pin);
            jdbc.update("DELETE FROM epin WHERE id = ?", pin);
        }
        for (UUID id : associates) {
            jdbc.update("DELETE FROM settings_audit_log WHERE changed_by_associate_id = ? OR summary LIKE ?",
                id, "%" + "del-" + id + "%");
        }
        for (int i = associates.size() - 1; i >= 0; i--) {
            jdbc.update("DELETE FROM associate_nominee WHERE associate_id = ?", associates.get(i));
            jdbc.update("DELETE FROM associate WHERE id = ?", associates.get(i));
        }
    }

    @Test
    void leafIsDeletedAndJoinPinGoesBackToItsHolder() {
        jdbc.update("INSERT INTO associate_nominee (id, associate_id, nominee_name, updated_at) VALUES (?, ?, 'N', ?)",
            UUID.randomUUID(), member, Timestamp.from(Instant.now()));
        // Earlier history with the member as actor stays, just unlinked.
        UUID otherPin = seedPin("UNUSED", null, null, null);
        jdbc.update("INSERT INTO epin_event (id, epin_id, event_type, actor_id, at) VALUES (?, ?, 'TRANSFERRED', ?, ?)",
            UUID.randomUUID(), otherPin, member, Timestamp.from(Instant.now()));

        assertThat(service.deletable(List.of(sponsor, member))).containsExactly(member);
        service.delete(member, SEED_ADMIN, AssociateRole.ADMIN);

        assertThat(associateRepository.findById(member)).isEmpty();
        Map<String, Object> pin = jdbc.queryForMap("SELECT status, allocated_to, redeemed_to FROM epin WHERE id = ?", joinPin);
        assertThat(pin.get("status")).isEqualTo("ALLOCATED");
        assertThat(pin.get("allocated_to")).isEqualTo(sponsor);
        assertThat(pin.get("redeemed_to")).isNull();
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM epin_event WHERE epin_id = ? AND event_type = 'RETURNED'",
            Integer.class, joinPin)).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM epin_event WHERE epin_id = ? AND actor_id IS NULL",
            Integer.class, otherPin)).isEqualTo(1);
        // Their leg slot is free again.
        assertThat(associateRepository.existsByParentIdAndPosition(sponsor, "L")).isFalse();
        // Sponsor no longer has a downline, but now holds the returned pin.
        assertThat(service.blockers(sponsor)).containsExactly("holds e-Pins");
    }

    @Test
    void pinRedeemedStraightFromThePoolGoesBackUnused() {
        jdbc.update("UPDATE epin SET allocated_to = NULL WHERE id = ?", joinPin);
        service.delete(member, SEED_ADMIN, AssociateRole.ADMIN);
        Map<String, Object> pin = jdbc.queryForMap("SELECT status, allocated_to FROM epin WHERE id = ?", joinPin);
        assertThat(pin.get("status")).isEqualTo("UNUSED");
        assertThat(pin.get("allocated_to")).isNull();
    }

    @Test
    void placedDownlineBlocks() {
        assertThat(service.blockers(sponsor)).containsExactly("has associates under them");
        assertThatThrownBy(() -> service.delete(sponsor, SEED_ADMIN, AssociateRole.ADMIN))
            .isInstanceOf(AdminUserException.class)
            .satisfies(e -> assertThat(((AdminUserException) e).getStatus()).isEqualTo(HttpStatus.CONFLICT))
            .hasMessageContaining("has associates under them");
        assertThat(associateRepository.findById(sponsor)).isPresent();
    }

    @Test
    void sponsoredOnlyDownlineBlocks() {
        // Sponsored by member but placed under sponsor's right leg.
        seedAssociate(member, sponsor, "R");
        assertThat(service.blockers(member)).containsExactly("has associates under them");
    }

    @Test
    void heldPinBlocks() {
        seedPin("ALLOCATED", member, null, null);
        assertThat(service.blockers(member)).containsExactly("holds e-Pins");
        assertThat(service.deletable(List.of(member))).isEmpty();
    }

    @Test
    void managerCannotDelete() {
        assertThatThrownBy(() -> service.delete(member, SEED_ADMIN, AssociateRole.MANAGER))
            .isInstanceOf(AdminUserException.class)
            .satisfies(e -> assertThat(((AdminUserException) e).getStatus()).isEqualTo(HttpStatus.FORBIDDEN));
        assertThat(associateRepository.findById(member)).isPresent();
    }

    @Test
    void adminAccountsAreNotDeletableHere() {
        assertThat(service.deletable(List.of(SEED_ADMIN))).isEmpty();
        assertThatThrownBy(() -> service.delete(SEED_ADMIN, SEED_ADMIN, AssociateRole.ADMIN))
            .isInstanceOf(AssociateNotFoundException.class);
    }

    private UUID seedAssociate(UUID sponsorId, UUID parentId, String position) {
        UUID id = UUID.randomUUID();
        Associate a = new Associate();
        a.setId(id);
        a.setName("Delete Test");
        a.setKycStatus(KycStatus.PENDING);
        a.setJoinedAt(Instant.now());
        a.setCumulativeMatchedVolume(BigDecimal.ZERO);
        a.setUserId("del-" + id);
        a.setPasswordHash("x");
        a.setRole(AssociateRole.ASSOCIATE);
        a.setRankId(SILVER_RANK_ID);
        a.setStatus(AssociateStatus.ACTIVE);
        a.setSponsorId(sponsorId);
        a.setParentId(parentId);
        a.setPosition(position);
        associateRepository.saveAndFlush(a);
        associates.add(id);
        return id;
    }

    private UUID seedPin(String status, UUID allocatedTo, UUID redeemedTo, String redemptionType) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO epin (id, code, batch_id, status, generated_by, generated_at, allocated_to,"
                + " redeemed_to, redemption_type) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?)",
            id, id.toString().substring(0, 20), status, SEED_ADMIN, Timestamp.from(Instant.now()),
            allocatedTo, redeemedTo, redemptionType);
        pins.add(id);
        return id;
    }
}
