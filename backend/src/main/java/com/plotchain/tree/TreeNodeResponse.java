package com.plotchain.tree;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.plotchain.associate.KycStatus;

import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;

public record TreeNodeResponse(
    UUID id, String userId, String name, String designation, KycStatus kycStatus, String position,
    BigDecimal leftLegVolume, BigDecimal rightLegVolume,
    BigDecimal totalLeftBusiness, BigDecimal totalRightBusiness,
    boolean skewedLegsFlag, boolean stagnantFlag, boolean plotBuyer, boolean hasPhoto,
    // Admin only: true = Red (joined without a >= 1100 e-PIN, not moved to Green). Left out of
    // the JSON on the associate /my-tree routes, which must not reveal who in the downline is Red.
    @JsonInclude(JsonInclude.Include.NON_NULL) Boolean red,
    List<TreeNodeResponse> children) {}
