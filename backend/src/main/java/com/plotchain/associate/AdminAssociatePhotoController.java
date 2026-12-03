package com.plotchain.associate;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.util.UUID;

// Admin sets an associate's profile photo (the photo slot on the Add Associate Congratulations card).
// Admin-only through SecurityConfig's blanket POST /api/** rule; same validation as the self upload.
@RestController
@RequestMapping("/api/admin/associates/{id}/photo")
public class AdminAssociatePhotoController {

    private final AssociatePhotoService associatePhotoService;

    public AdminAssociatePhotoController(AssociatePhotoService associatePhotoService) {
        this.associatePhotoService = associatePhotoService;
    }

    @PostMapping
    public ResponseEntity<Void> upload(@PathVariable UUID id, @RequestParam("file") MultipartFile file) {
        associatePhotoService.uploadPhoto(id, file);
        return ResponseEntity.noContent().build();
    }
}
