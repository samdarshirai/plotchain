package com.plotchain.epin;

import com.plotchain.associate.Associate;
import com.plotchain.associate.AssociateNomineeRepository;
import com.plotchain.associate.AssociateNotFoundException;
import com.plotchain.associate.AssociateRepository;
import com.plotchain.associate.AssociateRole;
import com.plotchain.associate.AssociateStatus;
import com.plotchain.associate.KycStatus;
import com.plotchain.rank.RankTier;
import com.plotchain.rank.RankTierRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

// Real H2 + Flyway: proves the Join create-and-activate transaction end to end.
@SpringBootTest
@ActiveProfiles("test")
@Transactional
class EPinJoinIntegrationTest {

    @Autowired EPinService epinService;
    @Autowired EPinRepository epinRepository;
    @Autowired AssociateRepository associateRepository;
    @Autowired AssociateNomineeRepository nomineeRepository;
    @Autowired RankTierRepository rankTierRepository;

    UUID rankId;

    @BeforeEach
    void rank() {
        rankId = rankTierRepository.findAllByOrderByRankOrder().stream().findFirst().map(RankTier::getId).orElseThrow();
    }

    private Associate member(String userId, UUID parent, String pos) {
        Associate a = new Associate();
        a.setId(UUID.randomUUID());
        a.setUserId(userId);
        a.setName("N " + userId);
        a.setEmail(userId + "@t.local");
        a.setPasswordHash("x");
        a.setRole(AssociateRole.ASSOCIATE);
        a.setStatus(AssociateStatus.ACTIVE);
        a.setKycStatus(KycStatus.VERIFIED);
        a.setJoinedAt(Instant.now());
        a.setCumulativeMatchedVolume(BigDecimal.ZERO);
        a.setRankId(rankId);
        a.setParentId(parent);
        a.setPosition(pos);
        return associateRepository.saveAndFlush(a);
    }

    private EPin pin(UUID holder, EPinType type) {
        EPin e = new EPin();
        e.setId(UUID.randomUUID());
        e.setCode("C" + UUID.randomUUID().toString().substring(0, 8));
        e.setBatchId(12345);
        e.setStatus(EPinStatus.ALLOCATED);
        e.setAllocatedTo(holder);
        e.setGeneratedBy(holder);
        e.setGeneratedAt(Instant.now());
        e.setPinType(type);
        return epinRepository.saveAndFlush(e);
    }

    private JoinEPinRequest req(String sponsor, String pos, String pan, String aadhaar) {
        return req(sponsor, null, pos, pan, aadhaar);
    }

    private JoinEPinRequest req(String sponsor, String placement, String pos, String pan, String aadhaar) {
        return new JoinEPinRequest("New Person", sponsor, placement, pos, null, pan, aadhaar, null, null, null,
            null, "9876543210", "Delhi", "Central", "Addr", null, "Nom", "Son", "pw");
    }

    @Test
    void joinCreatesActiveMemberOnTheSponsorsLegAndSpendsThePin() {
        Associate me = member("JN1", null, null);
        Associate legChild = member("JN2", me.getId(), "L");
        EPin pin = pin(me.getId(), EPinType.REGISTRATION);

        JoinEPinResponse res = epinService.join(pin.getId(), req("JN1", "L", "ABCDE1234F", "123456789012"), me.getId());

        Associate created = associateRepository.findByUserId(res.userId()).orElseThrow();
        assertThat(created.getStatus()).isEqualTo(AssociateStatus.ACTIVE);
        assertThat(created.getParentId()).isEqualTo(legChild.getId()); // first free slot down the left leg
        assertThat(created.getPosition()).isEqualTo("L");
        assertThat(created.getSponsorId()).isEqualTo(me.getId());
        assertThat(created.getPanNumber()).isEqualTo("ABCDE1234F");
        assertThat(res.temporaryPassword()).isNotBlank();
        assertThat(res.transactionPassword()).isNotBlank();
        assertThat(created.getTransactionPasswordHash()).isNotBlank().isNotEqualTo(res.transactionPassword());
        assertThat(nomineeRepository.findByAssociateId(created.getId())).isPresent();
        EPin spent = epinRepository.findById(pin.getId()).orElseThrow();
        assertThat(spent.getStatus()).isEqualTo(EPinStatus.USED);
        assertThat(spent.getRedeemedTo()).isEqualTo(created.getId());
    }

    // Associate Directory Red/Green: >= 1100 joins Green; a 0 or cheaper pin joins Red.
    @Test
    void pinValueDecidesRedOrGreen() {
        Associate me = member("JG1", null, null);
        EPin free = pin(me.getId(), EPinType.REGISTRATION);
        EPin cheap = pin(me.getId(), EPinType.REGISTRATION);
        cheap.setPinValue(new BigDecimal("500"));
        epinRepository.saveAndFlush(cheap);
        EPin paid = pin(me.getId(), EPinType.REGISTRATION);
        paid.setPinValue(new BigDecimal("1100"));
        epinRepository.saveAndFlush(paid);

        String redFree = epinService.join(free.getId(), req("JG1", "L", "AAAAA1111A", "111111111111"), me.getId()).userId();
        String redCheap = epinService.join(cheap.getId(), req("JG1", "L", "BBBBB2222B", "222222222222"), me.getId()).userId();
        String green = epinService.join(paid.getId(), req("JG1", "R", "CCCCC3333C", "333333333333"), me.getId()).userId();

        assertThat(associateRepository.findByUserId(redFree).orElseThrow().isGreen()).isFalse();
        assertThat(associateRepository.findByUserId(redCheap).orElseThrow().isGreen()).isFalse();
        assertThat(associateRepository.findByUserId(green).orElseThrow().isGreen()).isTrue();
    }

    @Test
    void sponsorOutsideMyDownlineIsNotFound() {
        Associate me = member("JN3", null, null);
        member("JN4", null, null);
        EPin pin = pin(me.getId(), EPinType.REGISTRATION);
        assertThatThrownBy(() -> epinService.join(pin.getId(), req("JN4", "L", "ABCDE1234F", "123456789012"), me.getId()))
            .isInstanceOf(AssociateNotFoundException.class);
    }

    @Test
    void topupPinCannotRegisterAMember() {
        Associate me = member("JN5", null, null);
        EPin pin = pin(me.getId(), EPinType.TOPUP);
        assertThatThrownBy(() -> epinService.join(pin.getId(), req("JN5", "L", "ABCDE1234F", "123456789012"), me.getId()))
            .isInstanceOf(EPinInvalidStateException.class);
    }

    @Test
    void duplicatePanOrAadhaarIsRejected() {
        Associate me = member("JN6", null, null);
        pin(me.getId(), EPinType.REGISTRATION);
        EPin p1 = pin(me.getId(), EPinType.REGISTRATION);
        epinService.join(p1.getId(), req("JN6", "L", "ABCDE1234F", "123456789012"), me.getId());
        EPin p2 = pin(me.getId(), EPinType.REGISTRATION);
        assertThatThrownBy(() -> epinService.join(p2.getId(), req("JN6", "R", "ABCDE1234F", "999999999999"), me.getId()))
            .isInstanceOf(EPinDuplicateIdentityException.class).hasMessage("PAN_TAKEN");
        assertThatThrownBy(() -> epinService.join(p2.getId(), req("JN6", "R", "ZZZZZ9999Z", "123456789012"), me.getId()))
            .isInstanceOf(EPinDuplicateIdentityException.class).hasMessage("AADHAAR_TAKEN");
        assertThat(epinRepository.findById(p2.getId()).orElseThrow().getStatus()).isEqualTo(EPinStatus.ALLOCATED);
    }

    @Test
    void explicitPlacementInMyDownlineIsUsedDirectly() {
        Associate me = member("JN7", null, null);
        Associate left = member("JN8", me.getId(), "L");
        member("JN9", left.getId(), "L");
        EPin pin = pin(me.getId(), EPinType.REGISTRATION);

        JoinEPinResponse res = epinService.join(pin.getId(), req("JN7", "JN8", "R", "ABCDE1234F", "123456789012"), me.getId());

        Associate created = associateRepository.findByUserId(res.userId()).orElseThrow();
        assertThat(created.getParentId()).isEqualTo(left.getId());
        assertThat(created.getPosition()).isEqualTo("R");
    }

    @Test
    void placementOutsideMyDownlineIsNotFound() {
        Associate me = member("JN10", null, null);
        member("JN11", null, null);
        EPin pin = pin(me.getId(), EPinType.REGISTRATION);
        assertThatThrownBy(() -> epinService.join(pin.getId(), req("JN10", "JN11", "L", "ABCDE1234F", "123456789012"), me.getId()))
            .isInstanceOf(AssociateNotFoundException.class);
    }
}
