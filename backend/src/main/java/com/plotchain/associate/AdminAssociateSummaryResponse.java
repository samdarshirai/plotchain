package com.plotchain.associate;

import java.time.Instant;
import java.util.UUID;

public record AdminAssociateSummaryResponse(
    UUID id, String userId, String name, String designation, KycStatus kycStatus,
    AssociateStatus status, Instant joinedAt, Instant lastActiveAt,
    String sponsorUserId, String sponsorName, String position, AssociateRole role,
    String loginPassword, String transactionPassword, String phone, String email, Instant activatedAt,
    boolean plotBuyer, String parentUserId, boolean hasPhoto) {}
