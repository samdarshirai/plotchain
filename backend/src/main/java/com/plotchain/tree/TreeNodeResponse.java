package com.plotchain.tree;

import com.plotchain.associate.KycStatus;

import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;

public record TreeNodeResponse(
    UUID id, String userId, String name, String designation, KycStatus kycStatus, String position,
    BigDecimal leftLegVolume, BigDecimal rightLegVolume,
    BigDecimal totalLeftBusiness, BigDecimal totalRightBusiness,
    boolean skewedLegsFlag, boolean stagnantFlag, boolean plotBuyer, boolean hasPhoto, List<TreeNodeResponse> children) {}
