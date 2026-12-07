package com.plotchain.associate;

import java.util.List;
import java.util.Set;
import java.util.UUID;

// deletableIds: rows an admin may delete (AssociateDeletionService); only the admin directory fills it.
public record AdminAssociatePageResponse(
    List<AdminAssociateSummaryResponse> associates, int page, int size, long totalElements, Set<UUID> deletableIds) {

    public AdminAssociatePageResponse(List<AdminAssociateSummaryResponse> associates, int page, int size, long totalElements) {
        this(associates, page, size, totalElements, Set.of());
    }

    public AdminAssociatePageResponse withDeletableIds(Set<UUID> ids) {
        return new AdminAssociatePageResponse(associates, page, size, totalElements, ids);
    }
}
