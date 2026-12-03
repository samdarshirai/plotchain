package com.plotchain.epin;

import com.plotchain.associate.AssociatePhotoService;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.util.UUID;

// The photo slot on the e-Pin Join Congratulations card: the associate who just registered a member
// with this pin may save that member's profile photo, for EPinService.JOINED_PHOTO_WINDOW after the join.
// The member is resolved from the pin, never taken from the request.
@RestController
public class JoinedMemberPhotoController {

    private final EPinService epinService;
    private final AssociatePhotoService associatePhotoService;

    public JoinedMemberPhotoController(EPinService epinService, AssociatePhotoService associatePhotoService) {
        this.epinService = epinService;
        this.associatePhotoService = associatePhotoService;
    }

    @PostMapping("/api/associates/me/epins/{id}/joined-photo")
    public ResponseEntity<Void> upload(@PathVariable UUID id, @RequestParam("file") MultipartFile file,
                                       @AuthenticationPrincipal UUID associateId) {
        associatePhotoService.uploadPhoto(epinService.joinedMemberForPhoto(id, associateId), file);
        return ResponseEntity.noContent().build();
    }
}
