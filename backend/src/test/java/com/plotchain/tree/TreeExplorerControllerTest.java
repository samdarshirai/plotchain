package com.plotchain.tree;

import com.plotchain.associate.Associate;
import com.plotchain.associate.AssociateRepository;
import com.plotchain.associate.AssociateRole;
import com.plotchain.associate.KycStatus;
import com.plotchain.auth.JwtService;
import com.plotchain.cycle.CycleRepository;
import com.plotchain.cycle.CycleStatus;
import com.plotchain.legvolume.LegVolumeRepository;
import com.plotchain.rank.RankTierRepository;
import com.plotchain.sales.SaleRepository;
import com.plotchain.sales.SaleStatus;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class TreeExplorerControllerTest {

    @Autowired MockMvc mockMvc;
    @Autowired JwtService jwtService;

    @MockBean AssociateRepository associateRepository;
    @MockBean RankTierRepository rankTierRepository;
    @MockBean CycleRepository cycleRepository;
    @MockBean LegVolumeRepository legVolumeRepository;
    @MockBean SaleRepository saleRepository;

    private static final UUID ROOT_ID = UUID.randomUUID();

    private String tokenFor(AssociateRole role) {
        Associate associate = new Associate();
        associate.setId(UUID.randomUUID());
        associate.setRole(role);
        // Configure the mock to return this ACTIVE associate when queried during filter authentication
        when(associateRepository.findById(associate.getId())).thenReturn(Optional.of(associate));
        return jwtService.generateToken(associate);
    }

    private Associate seedRoot() {
        Associate a = new Associate();
        a.setId(ROOT_ID);
        a.setUserId("VP00001");
        a.setName("Root");
        a.setRole(AssociateRole.ASSOCIATE);
        a.setKycStatus(KycStatus.PENDING);
        a.setJoinedAt(Instant.now());
        return a;
    }

    @Test
    void companyTreeReturnsTheRootUserForAnAdminToken() throws Exception {
        Associate rootUser = new Associate();
        rootUser.setId(UUID.randomUUID());
        rootUser.setUserId("VP00000");
        rootUser.setName("Root User");
        rootUser.setRole(AssociateRole.ASSOCIATE);
        rootUser.setKycStatus(KycStatus.VERIFIED);
        rootUser.setJoinedAt(Instant.now());
        when(associateRepository.findFirstByParentIdIsNullAndRole(AssociateRole.ASSOCIATE)).thenReturn(Optional.of(rootUser));
        when(rankTierRepository.findAllByOrderByRankOrder()).thenReturn(List.of());
        when(cycleRepository.findFirstByStatusOrderByPeriodStartDesc(CycleStatus.CLOSED)).thenReturn(Optional.empty());

        mockMvc.perform(get("/api/admin/tree")
                .header("Authorization", "Bearer " + tokenFor(AssociateRole.ADMIN)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.userId").value("VP00000"))
            .andExpect(jsonPath("$.red").value(true))
            .andExpect(jsonPath("$.totalLeftBusiness").value(0))
            .andExpect(jsonPath("$.totalRightBusiness").value(0));
    }

    @Test
    void companyTreeIsForbiddenForAnAssociateToken() throws Exception {
        mockMvc.perform(get("/api/admin/tree")
                .header("Authorization", "Bearer " + tokenFor(AssociateRole.ASSOCIATE)))
            .andExpect(status().isForbidden());
    }

    @Test
    void subtreeReturnsTheRootNodeForAnyAdminFamilyToken() throws Exception {
        when(associateRepository.findByIdAndRole(ROOT_ID, AssociateRole.ASSOCIATE)).thenReturn(Optional.of(seedRoot()));
        when(rankTierRepository.findAllByOrderByRankOrder()).thenReturn(List.of());
        when(cycleRepository.findFirstByStatusOrderByPeriodStartDesc(CycleStatus.CLOSED)).thenReturn(Optional.empty());

        mockMvc.perform(get("/api/admin/tree/" + ROOT_ID)
                .header("Authorization", "Bearer " + tokenFor(AssociateRole.ADMIN)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.userId").value("VP00001"));
    }

    @Test
    void adminSubtreeMarksRedAndGreenAssociates() throws Exception {
        Associate root = seedRoot();
        root.setGreen(true);
        Associate child = seedRoot();
        child.setId(UUID.randomUUID());
        child.setUserId("VP00002");
        when(associateRepository.findByParentId(ROOT_ID)).thenReturn(List.of(child));
        when(associateRepository.findByIdAndRole(ROOT_ID, AssociateRole.ASSOCIATE)).thenReturn(Optional.of(root));
        when(rankTierRepository.findAllByOrderByRankOrder()).thenReturn(List.of());
        when(cycleRepository.findFirstByStatusOrderByPeriodStartDesc(CycleStatus.CLOSED)).thenReturn(Optional.empty());

        mockMvc.perform(get("/api/admin/tree/" + ROOT_ID)
                .header("Authorization", "Bearer " + tokenFor(AssociateRole.ADMIN)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.red").value(false))
            .andExpect(jsonPath("$.children[0].red").value(true));
    }

    @Test
    void subtreeReturnsEveryLevelWithNoDepthCap() throws Exception {
        Associate root = seedRoot();
        Associate previous = root;
        for (int i = 1; i <= 8; i++) {
            Associate a = new Associate();
            a.setId(UUID.randomUUID());
            a.setUserId("VP0000" + i);
            a.setName("Level " + i);
            a.setRole(AssociateRole.ASSOCIATE);
            a.setKycStatus(KycStatus.PENDING);
            a.setJoinedAt(Instant.now());
            when(associateRepository.findByParentId(previous.getId())).thenReturn(List.of(a));
            previous = a;
        }

        when(associateRepository.findByIdAndRole(ROOT_ID, AssociateRole.ASSOCIATE)).thenReturn(Optional.of(root));
        when(rankTierRepository.findAllByOrderByRankOrder()).thenReturn(List.of());
        when(cycleRepository.findFirstByStatusOrderByPeriodStartDesc(CycleStatus.CLOSED)).thenReturn(Optional.empty());

        mockMvc.perform(get("/api/admin/tree/" + ROOT_ID)
                .header("Authorization", "Bearer " + tokenFor(AssociateRole.ADMIN)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.children[0].children[0].children[0].children[0].children[0].children[0].children[0].children[0].userId").value("VP00008"));
    }

    @Test
    void subtreeIsForbiddenForAnAssociateToken() throws Exception {
        mockMvc.perform(get("/api/admin/tree/" + ROOT_ID)
                .header("Authorization", "Bearer " + tokenFor(AssociateRole.ASSOCIATE)))
            .andExpect(status().isForbidden());
    }

    @Test
    void searchReturnsTheAncestorPath() throws Exception {
        Associate root = seedRoot();
        when(associateRepository.findByUserId("VP00001")).thenReturn(Optional.of(root));
        when(associateRepository.findAncestorChain(ROOT_ID)).thenReturn(List.of(ROOT_ID));
        when(associateRepository.findAllById(List.of(ROOT_ID))).thenReturn(List.of(root));

        mockMvc.perform(get("/api/admin/tree/search").param("q", "VP00001")
                .header("Authorization", "Bearer " + tokenFor(AssociateRole.ADMIN)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.ancestorPath[0].userId").value("VP00001"));
    }

    @Test
    void nodeDetailsReturnsTheHoverDetailsForAnAdminToken() throws Exception {
        Associate root = seedRoot();
        when(associateRepository.findByIdAndRole(ROOT_ID, AssociateRole.ASSOCIATE)).thenReturn(Optional.of(root));
        when(associateRepository.findByParentId(ROOT_ID)).thenReturn(List.of());
        when(associateRepository.countDownlineByPosition(ROOT_ID, "L")).thenReturn(0L);
        when(associateRepository.countDownlineByPosition(ROOT_ID, "R")).thenReturn(0L);
        when(associateRepository.countDownlineByPositionAndStatus(eq(ROOT_ID), eq("L"), any())).thenReturn(0L);
        when(associateRepository.countDownlineByPositionAndStatus(eq(ROOT_ID), eq("R"), any())).thenReturn(0L);
        when(legVolumeRepository.totalBusiness(ROOT_ID))
            .thenReturn(new LegVolumeRepository.LegBusinessTotals(BigDecimal.ZERO, BigDecimal.ZERO));
        when(saleRepository.sumSelfBusiness(ROOT_ID, null)).thenReturn(BigDecimal.ZERO);
        when(saleRepository.sumOpenCycleLegBusiness(ROOT_ID, "L")).thenReturn(BigDecimal.ZERO);
        when(saleRepository.sumOpenCycleLegBusiness(ROOT_ID, "R")).thenReturn(BigDecimal.ZERO);

        mockMvc.perform(get("/api/admin/tree/" + ROOT_ID + "/details")
                .header("Authorization", "Bearer " + tokenFor(AssociateRole.ADMIN)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.userId").value("VP00001"))
            .andExpect(jsonPath("$.leftMemberId").doesNotExist());
    }

    @Test
    void nodeDetailsReturns404ForAnUnknownAssociateId() throws Exception {
        UUID unknownId = UUID.randomUUID();
        when(associateRepository.findByIdAndRole(unknownId, AssociateRole.ASSOCIATE)).thenReturn(Optional.empty());

        mockMvc.perform(get("/api/admin/tree/" + unknownId + "/details")
                .header("Authorization", "Bearer " + tokenFor(AssociateRole.ADMIN)))
            .andExpect(status().isNotFound());
    }

    @Test
    void nodeDetailsIsForbiddenForAnAssociateToken() throws Exception {
        mockMvc.perform(get("/api/admin/tree/" + ROOT_ID + "/details")
                .header("Authorization", "Bearer " + tokenFor(AssociateRole.ASSOCIATE)))
            .andExpect(status().isForbidden());
    }

    @Test
    void photoIsForbiddenForAnAssociateToken() throws Exception {
        mockMvc.perform(get("/api/admin/tree/" + ROOT_ID + "/photo")
                .header("Authorization", "Bearer " + tokenFor(AssociateRole.ASSOCIATE)))
            .andExpect(status().isForbidden());
    }

    @Test
    void photoReturns404WhenTheAssociateHasNoPhoto() throws Exception {
        mockMvc.perform(get("/api/admin/tree/" + UUID.randomUUID() + "/photo")
                .header("Authorization", "Bearer " + tokenFor(AssociateRole.ADMIN)))
            .andExpect(status().isNotFound());
    }
}
