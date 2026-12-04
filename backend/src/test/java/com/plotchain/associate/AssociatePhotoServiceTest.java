package com.plotchain.associate;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.mock.web.MockMultipartFile;

import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class AssociatePhotoServiceTest {

    @Mock AssociateRepository associateRepository;
    @Mock AssociatePhotoRepository associatePhotoRepository;

    AssociatePhotoService service;
    private static final UUID ASSOCIATE_ID = UUID.randomUUID();

    @BeforeEach
    void setUp() {
        service = new AssociatePhotoService(associateRepository, associatePhotoRepository);
    }

    private Associate seededAssociate() {
        Associate a = new Associate();
        a.setId(ASSOCIATE_ID);
        a.setRole(AssociateRole.ASSOCIATE);
        return a;
    }

    private static byte[] noisyPng(int w, int h, boolean alpha) throws Exception {
        java.awt.image.BufferedImage img = new java.awt.image.BufferedImage(
            w, h, alpha ? java.awt.image.BufferedImage.TYPE_INT_ARGB : java.awt.image.BufferedImage.TYPE_INT_RGB);
        java.util.Random r = new java.util.Random(7);
        for (int y = 0; y < h; y++) {
            for (int x = 0; x < w; x++) {
                img.setRGB(x, y, alpha ? 0x00000000 : r.nextInt(0xFFFFFF));
            }
        }
        java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
        javax.imageio.ImageIO.write(img, "png", bos);
        return bos.toByteArray();
    }

    private AssociatePhoto upload(byte[] bytes, String type) {
        when(associateRepository.findById(ASSOCIATE_ID)).thenReturn(Optional.of(seededAssociate()));
        when(associatePhotoRepository.findByAssociateId(ASSOCIATE_ID)).thenReturn(Optional.empty());
        when(associatePhotoRepository.save(any())).thenAnswer(inv -> inv.getArgument(0));
        service.uploadPhoto(ASSOCIATE_ID, new MockMultipartFile("file", "photo", type, bytes));
        org.mockito.ArgumentCaptor<AssociatePhoto> captor = org.mockito.ArgumentCaptor.forClass(AssociatePhoto.class);
        verify(associatePhotoRepository).save(captor.capture());
        return captor.getValue();
    }

    @Test
    void uploadPhotoCompressesALargeNoisyImageToASquareJpegUnder250Kb() throws Exception {
        byte[] big = noisyPng(3000, 2000, false); // several MB of incompressible noise

        AssociatePhoto saved = upload(big, "image/png");

        assertThat(saved.getContentType()).isEqualTo("image/jpeg");
        assertThat(saved.getContent().length).isLessThanOrEqualTo(250 * 1024);
        java.awt.image.BufferedImage out = javax.imageio.ImageIO.read(
            new java.io.ByteArrayInputStream(saved.getContent()));
        assertThat(out.getWidth()).isEqualTo(out.getHeight()).isLessThanOrEqualTo(512);
    }

    @Test
    void uploadPhotoFlattensTransparencyOntoWhite() throws Exception {
        AssociatePhoto saved = upload(noisyPng(200, 200, true), "image/png");

        java.awt.image.BufferedImage out = javax.imageio.ImageIO.read(
            new java.io.ByteArrayInputStream(saved.getContent()));
        int rgb = out.getRGB(out.getWidth() / 2, out.getHeight() / 2);
        assertThat((rgb >> 16) & 0xFF).isGreaterThan(240);
    }

    @Test
    void uploadPhotoRejectsABodyThatIsNotAnImage() {
        when(associateRepository.findById(ASSOCIATE_ID)).thenReturn(Optional.of(seededAssociate()));
        MockMultipartFile file = new MockMultipartFile("file", "photo.png", "image/png", new byte[]{1, 2, 3});

        assertThatThrownBy(() -> service.uploadPhoto(ASSOCIATE_ID, file))
            .isInstanceOf(InvalidPhotoUploadException.class);
        verify(associatePhotoRepository, never()).save(any());
    }

    @Test
    void exifOrientationSixRotatesALandscapeIntoPortrait() {
        java.awt.image.BufferedImage wide = new java.awt.image.BufferedImage(40, 20, java.awt.image.BufferedImage.TYPE_INT_RGB);
        java.awt.image.BufferedImage rotated = PhotoCompressor.applyOrientation(wide, 6);
        assertThat(rotated.getWidth()).isEqualTo(20);
        assertThat(rotated.getHeight()).isEqualTo(40);
    }

    @Test
    void uploadPhotoRejectsAnEmptyFile() {
        when(associateRepository.findById(ASSOCIATE_ID)).thenReturn(Optional.of(seededAssociate()));
        MockMultipartFile file = new MockMultipartFile("file", "photo.png", "image/png", new byte[]{});

        assertThatThrownBy(() -> service.uploadPhoto(ASSOCIATE_ID, file))
            .isInstanceOf(InvalidPhotoUploadException.class);
        verify(associatePhotoRepository, never()).save(any());
    }

    @Test
    void uploadPhotoRejectsAnUnsupportedContentType() {
        when(associateRepository.findById(ASSOCIATE_ID)).thenReturn(Optional.of(seededAssociate()));
        MockMultipartFile file = new MockMultipartFile("file", "id.pdf", "application/pdf", new byte[]{1});

        assertThatThrownBy(() -> service.uploadPhoto(ASSOCIATE_ID, file))
            .isInstanceOf(InvalidPhotoUploadException.class);
        verify(associatePhotoRepository, never()).save(any());
    }

    @Test
    void getPhotoReturnsEmptyWhenNoneUploaded() {
        when(associatePhotoRepository.findByAssociateId(ASSOCIATE_ID)).thenReturn(Optional.empty());

        assertThat(service.getPhoto(ASSOCIATE_ID)).isEmpty();
    }

    @Test
    void removePhotoDeletesTheRow() {
        service.removePhoto(ASSOCIATE_ID);

        verify(associatePhotoRepository).deleteByAssociateId(ASSOCIATE_ID);
    }
}
