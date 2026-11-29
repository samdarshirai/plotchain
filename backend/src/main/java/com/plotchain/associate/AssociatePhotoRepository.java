package com.plotchain.associate;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface AssociatePhotoRepository extends JpaRepository<AssociatePhoto, UUID> {

    Optional<AssociatePhoto> findByAssociateId(UUID associateId);

    void deleteByAssociateId(UUID associateId);

    // Which of these associates have a photo -- one query for a whole tree, no bytes loaded.
    @Query("select p.associateId from AssociatePhoto p where p.associateId in :ids")
    List<UUID> findAssociateIdsWithPhoto(@Param("ids") Collection<UUID> ids);
}
