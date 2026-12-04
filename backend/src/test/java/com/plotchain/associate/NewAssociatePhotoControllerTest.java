package com.plotchain.associate;

import com.plotchain.auth.JwtService;
import com.plotchain.epin.EPin;
import com.plotchain.epin.EPinRepository;
import com.plotchain.epin.EPinStatus;
import com.plotchain.epin.RedemptionType;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

// The photo slot on the new-associate Congratulations card: the admin (Add Associate) and the
// associate who registered the member with an e-Pin (Join) can save the new member's photo.
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class NewAssociatePhotoControllerTest {

    @Autowired MockMvc mockMvc;
    @Autowired JwtService jwtService;
    @MockBean AssociateRepository associateRepository;
    @MockBean AssociatePhotoRepository associatePhotoRepository;
    @MockBean EPinRepository epinRepository;

    private final MockMultipartFile photo = new MockMultipartFile("file", "p.jpg", "image/jpeg", tinyJpeg());

    private Associate associate(AssociateRole role) {
        Associate a = new Associate();
        a.setId(UUID.randomUUID());
        a.setRole(role);
        a.setStatus(AssociateStatus.ACTIVE);
        when(associateRepository.findById(a.getId())).thenReturn(Optional.of(a));
        return a;
    }

    private String bearer(Associate a) { return "Bearer " + jwtService.generateToken(a); }

    private EPin joinedPin(UUID joiner, UUID member) {
        EPin pin = new EPin();
        pin.setId(UUID.randomUUID());
        pin.setStatus(EPinStatus.USED);
        pin.setRedemptionType(RedemptionType.ACTIVATION);
        pin.setRedeemedBy(joiner);
        pin.setRedeemedTo(member);
        pin.setRedeemedAt(Instant.now().minusSeconds(30));
        when(epinRepository.findById(pin.getId())).thenReturn(Optional.of(pin));
        return pin;
    }

    @Test
    void adminSavesTheNewAssociatesPhoto() throws Exception {
        Associate admin = associate(AssociateRole.ADMIN);
        Associate member = associate(AssociateRole.ASSOCIATE);

        mockMvc.perform(multipart("/api/admin/associates/{id}/photo", member.getId()).file(photo)
                .header("Authorization", bearer(admin)))
            .andExpect(status().isNoContent());

        verify(associatePhotoRepository).save(argThat(p -> member.getId().equals(p.getAssociateId())));
    }

    @Test
    void anAssociateCannotUseTheAdminPhotoEndpoint() throws Exception {
        Associate me = associate(AssociateRole.ASSOCIATE);
        Associate other = associate(AssociateRole.ASSOCIATE);

        mockMvc.perform(multipart("/api/admin/associates/{id}/photo", other.getId()).file(photo)
                .header("Authorization", bearer(me)))
            .andExpect(status().isForbidden());

        verify(associatePhotoRepository, never()).save(any());
    }

    @Test
    void theJoinerSavesThePhotoOfTheMemberTheirPinRegistered() throws Exception {
        Associate joiner = associate(AssociateRole.ASSOCIATE);
        Associate member = associate(AssociateRole.ASSOCIATE);
        EPin pin = joinedPin(joiner.getId(), member.getId());

        mockMvc.perform(multipart("/api/associates/me/epins/{id}/joined-photo", pin.getId()).file(photo)
                .header("Authorization", bearer(joiner)))
            .andExpect(status().isNoContent());

        verify(associatePhotoRepository).save(argThat(p -> member.getId().equals(p.getAssociateId())));
    }

    @Test
    void anyoneElseGetsNotFoundForThatPin() throws Exception {
        Associate joiner = associate(AssociateRole.ASSOCIATE);
        Associate stranger = associate(AssociateRole.ASSOCIATE);
        EPin pin = joinedPin(joiner.getId(), UUID.randomUUID());

        mockMvc.perform(multipart("/api/associates/me/epins/{id}/joined-photo", pin.getId()).file(photo)
                .header("Authorization", bearer(stranger)))
            .andExpect(status().isNotFound());

        verify(associatePhotoRepository, never()).save(any());
    }

    private static byte[] tinyJpeg() {
        try {
            java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
            javax.imageio.ImageIO.write(
                new java.awt.image.BufferedImage(8, 8, java.awt.image.BufferedImage.TYPE_INT_RGB), "jpg", bos);
            return bos.toByteArray();
        } catch (java.io.IOException e) {
            throw new java.io.UncheckedIOException(e);
        }
    }
}
