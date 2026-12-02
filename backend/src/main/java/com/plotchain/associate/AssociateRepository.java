package com.plotchain.associate;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface AssociateRepository extends JpaRepository<Associate, UUID> {

    // Admin register "Associate" text filter: ids whose name or userId contains :search
    // (same match as searchDirectory).
    @Query("""
        SELECT a.id FROM Associate a
        WHERE LOWER(a.name) LIKE LOWER(CONCAT('%', CAST(:search AS string), '%'))
        OR LOWER(a.userId) LIKE LOWER(CONCAT('%', CAST(:search AS string), '%'))
        """)
    List<UUID> findIdsBySearch(@Param("search") String search);

    // e-PIN activation: atomic PENDING -> ACTIVE, so two racing activations (or an admin suspend)
    // can't both win. Returns 0 if the associate was not PENDING.
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("UPDATE Associate a SET a.status = com.plotchain.associate.AssociateStatus.ACTIVE WHERE a.id = :id AND a.status = com.plotchain.associate.AssociateStatus.PENDING")
    int activateIfPending(@Param("id") UUID id);

    // Red -> Green (joined with a >= 1100 e-PIN, or an admin's "Move to Green").
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("UPDATE Associate a SET a.green = true WHERE a.id = :id")
    int markGreen(@Param("id") UUID id);

    // Plot-buyer mark: those of :ids with at least one non-cancelled booking as buyer.
    @Query("SELECT DISTINCT b.buyerAssociateId FROM PlotBooking b WHERE b.buyerAssociateId IN :ids "
        + "AND b.status <> com.plotchain.booking.BookingStatus.CANCELLED")
    List<UUID> findPlotBuyerIds(@Param("ids") java.util.Collection<UUID> ids);

    @Query("SELECT DISTINCT e.redeemedTo FROM EPin e WHERE e.redeemedTo IS NOT NULL "
        + "AND e.redemptionType = com.plotchain.epin.RedemptionType.ACTIVATION")
    List<UUID> findAllActivationEpinHolderIds();

    // Plot sale rule: a buyer must hold an ACTIVATION e-PIN (an epin row redeemed to them).
    @Query("SELECT COUNT(e) > 0 FROM EPin e WHERE e.redeemedTo = :id "
        + "AND e.redemptionType = com.plotchain.epin.RedemptionType.ACTIVATION")
    boolean hasActivationEpin(@Param("id") UUID id);

    @Query(value = """
        WITH RECURSIVE downline(id) AS (
            SELECT id FROM associate WHERE parent_id = :associateId
            UNION ALL
            SELECT a.id FROM associate a JOIN downline d ON a.parent_id = d.id
        )
        SELECT count(*) FROM downline
        """, nativeQuery = true)
    long countDownline(@Param("associateId") UUID associateId);

    // Network Growth chart's per-cycle cumulative downline size (dashboard-mockup spec §3.1):
    // same recursive-CTE shape as countDownline, with an exclusive upper bound on joined_at so
    // a cycle's point reflects "who was already in the downline by that cycle's close".
    // cutoffExclusive is the day AFTER that cycle's periodEnd (see DashboardService, which
    // computes it as cycle.getPeriodEnd().plusDays(1)).
    @Query(value = """
        WITH RECURSIVE downline(id) AS (
            SELECT id FROM associate WHERE parent_id = :associateId
            UNION ALL
            SELECT a.id FROM associate a JOIN downline d ON a.parent_id = d.id
        )
        SELECT count(*) FROM downline dl JOIN associate a2 ON a2.id = dl.id
        WHERE a2.joined_at < :cutoffExclusive
        """, nativeQuery = true)
    long countDownlineJoinedBefore(@Param("associateId") UUID associateId, @Param("cutoffExclusive") Instant cutoffExclusive);

    // KYC network summary bar (dashboard-mockup spec §3.1): downline-scoped KYC status counts,
    // same recursive-CTE shape as countDownline above but filtered on kyc_status instead.
    // kycStatus is passed as its enum .name() (String), not the enum itself -- nativeQuery=true
    // bypasses Hibernate's enum-to-JDBC-type resolution, the same reason findAncestorChainIds
    // above casts its UUID column to VARCHAR rather than trusting driver-specific type mapping.
    @Query(value = """
        WITH RECURSIVE downline(id) AS (
            SELECT id FROM associate WHERE parent_id = :associateId
            UNION ALL
            SELECT a.id FROM associate a JOIN downline d ON a.parent_id = d.id
        )
        SELECT count(*) FROM downline dl JOIN associate a2 ON a2.id = dl.id
        WHERE a2.kyc_status = :kycStatus
        """, nativeQuery = true)
    long countDownlineByKycStatus(@Param("associateId") UUID associateId, @Param("kycStatus") String kycStatus);

    // Dashboard's per-leg associate counts (Business Volume / Network & Income tiles): identical
    // shape to countDownline above, but the CTE's base case is seeded at the immediate LEFT or
    // RIGHT child (position = :position) instead of every immediate child -- everything from
    // there down is that child's own subtree, so this counts "how many associates are in my left
    // leg" / "in my right leg", not a filtered slice of the combined downline.
    @Query(value = """
        WITH RECURSIVE downline(id) AS (
            SELECT id FROM associate WHERE parent_id = :associateId AND position = :position
            UNION ALL
            SELECT a.id FROM associate a JOIN downline d ON a.parent_id = d.id
        )
        SELECT count(*) FROM downline
        """, nativeQuery = true)
    long countDownlineByPosition(@Param("associateId") UUID associateId, @Param("position") String position);

    // Admin Tree Explorer hover details: "Active Left/Right Member" count -- same leg-seeded CTE
    // as countDownlineByPosition above, combined with the status-filter-join shape
    // countDownlineByKycStatus already uses (status passed as its enum .name() for the same
    // nativeQuery=true enum-JDBC-mapping reason documented there).
    @Query(value = """
        WITH RECURSIVE downline(id) AS (
            SELECT id FROM associate WHERE parent_id = :associateId AND position = :position
            UNION ALL
            SELECT a.id FROM associate a JOIN downline d ON a.parent_id = d.id
        )
        SELECT count(*) FROM downline dl JOIN associate a2 ON a2.id = dl.id
        WHERE a2.status = :status
        """, nativeQuery = true)
    long countDownlineByPositionAndStatus(@Param("associateId") UUID associateId, @Param("position") String position, @Param("status") String status);

    // Email is no longer unique for associates; still used for admin staff accounts.
    boolean existsByEmail(String email);

    boolean existsByPhone(String phone);

    boolean existsByParentIdAndPosition(UUID parentId, String position);

    Optional<Associate> findFirstByParentIdAndPosition(UUID parentId, String position);

    boolean existsByPanNumber(String panNumber);

    boolean existsByAadhaarNumber(String aadhaarNumber);

    Optional<Associate> findByUserId(String userId);

    boolean existsByUserId(String userId);

    // Backs the parent-picker dropdown on the Create Associate form: admins pick a parent by
    // its human-readable userId (e.g. VSA51234), not the UUID primary key they never see.
    List<Associate> findAllByOrderByUserIdAsc();

    long countByRoleAndKycStatus(AssociateRole role, KycStatus kycStatus);

    long countByRole(AssociateRole role);

    // Company-wide join-count for AdminStatsService: not scoped to a single associate's
    // downline, and takes Instant to mirror searchDirectory's exclusive-upper-bound convention
    // (see that method's comment below).
    @Query("""
        SELECT COUNT(a) FROM Associate a
        WHERE a.role = :role AND a.joinedAt >= :start AND a.joinedAt < :end
        """)
    long countByRoleAndJoinedBetween(@Param("role") AssociateRole role, @Param("start") Instant start, @Param("end") Instant end);

    // Admin Dashboard rebuild's Network Growth chart (2026-08-23-admin-dashboard-mockup-design.md
    // §3.1): the org-wide sibling of countByRoleAndJoinedBetween above, unscoped by parent/sponsor
    // -- the admin dashboard has no single caller's downline to chart, unlike
    // AssociateRepository#countDownlineJoinedBefore on the associate side. cutoffExclusive is the
    // day AFTER a cycle's periodEnd, same exclusive-upper-bound convention as every other
    // cutoff in this repository.
    @Query("""
        SELECT COUNT(a) FROM Associate a
        WHERE a.role = :role AND a.joinedAt < :cutoffExclusive
        """)
    long countByRoleAndJoinedBefore(@Param("role") AssociateRole role, @Param("cutoffExclusive") Instant cutoffExclusive);

    // Admin Dashboard redesign 1a's Network Health "deepest leg" figure: the longest root-to-leaf
    // chain in the whole placement tree, counted in levels (a lone root = 1). Whole-tree walk from
    // every root (parent_id IS NULL), same recursive-CTE style as countDownline above. Returns a
    // numeric scalar, so it is exempt from the CAST(... AS VARCHAR) uuid-column workaround the
    // ancestor-chain queries need.
    @Query(value = """
        WITH RECURSIVE tree(id, depth) AS (
            SELECT id, 1 FROM associate WHERE parent_id IS NULL AND role = 'ASSOCIATE'
            UNION ALL
            SELECT a.id, t.depth + 1 FROM associate a JOIN tree t ON a.parent_id = t.id
        )
        SELECT COALESCE(MAX(depth), 0) FROM tree
        """, nativeQuery = true)
    long findDeepestLegDepth();

    Optional<Associate> findByIdAndRole(UUID id, AssociateRole role);

    // The tree root: the one parentless ASSOCIATE. Admin/manager rows are parentless too but are not tree nodes.
    Optional<Associate> findFirstByParentIdIsNullAndRole(AssociateRole role);

    boolean existsByParentIdIsNullAndRole(AssociateRole role);

    List<Associate> findByRoleOrderByUserIdAsc(AssociateRole role);

    List<Associate> findByRoleInOrderByUserIdAsc(java.util.Collection<AssociateRole> roles);

    // KYC-queue list query for KycReviewService.list(). Every PENDING associate belongs in the
    // review queue, including freshly-provisioned ones who have not uploaded a document yet --
    // the queue is the admin's to-do list of who still needs verifying. (An earlier revision
    // added an EXISTS(AssociateKycDocument) filter to hide zero-document associates; that hid
    // real work items, so it was removed.)
    Page<Associate> findByRoleAndKycStatusOrderByJoinedAtAsc(AssociateRole role, KycStatus kycStatus, Pageable pageable);

    // Withdrawal-eligibility dropdown (WithdrawalService.eligibleAssociates()): ACTIVE + KYC
    // VERIFIED associates only, scoped to role = ASSOCIATE like searchDirectory above (the
    // associate table also holds ADMIN rows).
    List<Associate> findByRoleAndStatusAndKycStatusOrderByUserIdAsc(AssociateRole role, AssociateStatus status, KycStatus kycStatus);

    long countByParentId(UUID parentId);

    List<Associate> findByParentId(UUID parentId);

    // Cycle-management unit 7 (docs/superpowers/specs/role-capability/2026-08-03-cycle-management-domain-design.md,
    // Decision #9): Sponsor Matching's per-sponsor sponsee lookup -- mirrors findByParentId's
    // shape exactly, but walks the sponsorship graph (sponsor_id), not the binary placement tree
    // (parent_id). The two are independent relationships on the same Associate row; a sponsor's
    // direct sponsees are not necessarily their binary-tree children.
    List<Associate> findBySponsorId(UUID sponsorId);

    // Walks UP from a target associate to the root of its binary-tree branch. depth 0 is the
    // target itself; each step further out is +1. ORDER BY depth DESC puts the root first and
    // the target last -- root-to-target inclusive, the order the UI expands top-down.
    //
    // Returns String, not UUID: a bare native scalar query (no owning entity / result-set
    // mapping) leaves Hibernate to trust whatever the JDBC driver's getObject() hands back for
    // the column. Postgres's driver returns a java.util.UUID for a uuid column, so a List<UUID>
    // return type works there -- but H2's driver returns a raw byte[] for this same query shape,
    // which Spring's ConversionService has no byte[]->UUID converter for, so it blows up with
    // ConverterNotFoundException in tests (H2-backed) despite being fine in production
    // (Postgres-backed). Casting to VARCHAR sidesteps the driver-specific object mapping
    // entirely and is standard SQL that behaves identically on both databases; findAncestorChain
    // below parses the canonical UUID text form back into UUID in Java. Do not "simplify" this
    // back to List<UUID> on the native query -- it will pass on Postgres and fail on H2.
    @Query(value = """
        WITH RECURSIVE ancestors(id, parent_id, depth) AS (
            SELECT id, parent_id, 0 FROM associate WHERE id = :associateId
            UNION ALL
            SELECT a.id, a.parent_id, anc.depth + 1
            FROM associate a JOIN ancestors anc ON a.id = anc.parent_id
        )
        SELECT CAST(id AS VARCHAR) FROM ancestors ORDER BY depth DESC
        """, nativeQuery = true)
    List<String> findAncestorChainIds(@Param("associateId") UUID associateId);

    default List<UUID> findAncestorChain(UUID associateId) {
        return findAncestorChainIds(associateId).stream().map(UUID::fromString).toList();
    }

    // Sales unit 7 (docs/superpowers/specs/role-capability/2026-08-03-sales-domain-design.md,
    // "Associate own view -- GET /api/associates/me/sales"): the associate's own sales plus
    // their full descendant subtree, for SaleService.getMySales() to filter Sale rows by.
    //
    // Base case is id = :associateId, not parent_id = :associateId like countDownline above --
    // this list must include the caller's own sales too, not just descendants'.
    //
    // Returns String, not UUID, cast via CAST(id AS VARCHAR): the same H2-vs-Postgres driver
    // reasoning as findAncestorChainIds above -- a bare native scalar query leaves Hibernate to
    // trust whatever the JDBC driver's getObject() hands back for the column, and H2's driver
    // returns a raw byte[] for a uuid column where Postgres's returns java.util.UUID, blowing
    // up with ConverterNotFoundException in H2-backed tests only. CAST to VARCHAR sidesteps the
    // driver-specific mapping and is standard SQL on both databases; the default method below
    // parses the canonical UUID text form back into UUID in Java. Do not "simplify" this back to
    // List<UUID> on the native query -- it will pass on Postgres and fail on H2.
    @Query(value = """
        WITH RECURSIVE downline(id) AS (
            SELECT id FROM associate WHERE id = :associateId
            UNION ALL
            SELECT a.id FROM associate a JOIN downline d ON a.parent_id = d.id
        )
        SELECT CAST(id AS VARCHAR) FROM downline
        """, nativeQuery = true)
    List<String> findSelfAndDownlineIds(@Param("associateId") UUID associateId);

    default List<UUID> findSelfAndDownline(UUID associateId) {
        return findSelfAndDownlineIds(associateId).stream().map(UUID::fromString).toList();
    }

    // My-tree search (associate-scoped): same LIKE-on-name-or-userId shape as searchDirectory
    // below, but restricted to a caller-supplied id set (the caller's own findSelfAndDownline
    // result) instead of "all associates" -- this is what keeps the /my-tree search bar scoped
    // to the associate's own downline instead of the whole company.
    @Query("""
        SELECT a FROM Associate a
        WHERE a.role = com.plotchain.associate.AssociateRole.ASSOCIATE
        AND a.id IN :ids
        AND (LOWER(a.name) LIKE LOWER(CONCAT('%', CAST(:search AS string), '%'))
             OR LOWER(a.userId) LIKE LOWER(CONCAT('%', CAST(:search AS string), '%')))
        ORDER BY a.userId ASC
        """)
    List<Associate> findByIdInAndNameOrUserIdContaining(@Param("ids") List<UUID> ids, @Param("search") String search);

    // All five filters are optional (null = "don't filter on this"). Scoped to role = ASSOCIATE
    // only -- this is the associate network directory, not the Admin Team staff roster.
    // joinedToExclusive is an EXCLUSIVE upper bound: callers pass the day *after* the last day
    // to include.
    // Ordering (newest-first vs userId) comes from the Pageable's Sort, not the query: Spring Data
    // drops ORDER BY when deriving the count query, which orphaned an :newestFirst bind parameter.
    // Postgres prepares this statement once and must assign every bind parameter a static type
    // up front, before it knows whether the value is actually null at runtime. Left untyped:
    // :search (String) inside CONCAT resolves to bytea, and LOWER(bytea) has no overload
    // ("function lower(bytea) does not exist"); :joinedFrom/:joinedToExclusive (Instant), used
    // only in a bare "? IS NULL" check with no adjoining comparison at that position, can't be
    // inferred at all ("could not determine data type of parameter"). H2 (used by this
    // repository's tests) infers types from context either way and never hits this -- only real
    // Postgres does. Explicit CASTs fix each bind's static type regardless of the runtime value.
    // :rankId/:kycStatus/:status don't need this: Hibernate resolves UUID- and enum-typed
    // parameters from their Java type alone, independent of the surrounding SQL expression.
    @Query("""
        SELECT a FROM Associate a
        WHERE a.role = com.plotchain.associate.AssociateRole.ASSOCIATE
        AND (:search IS NULL OR LOWER(a.name) LIKE LOWER(CONCAT('%', CAST(:search AS string), '%'))
             OR LOWER(a.userId) LIKE LOWER(CONCAT('%', CAST(:search AS string), '%')))
        AND (:rankId IS NULL OR a.rankId = :rankId)
        AND (:position IS NULL OR a.position = :position)
        AND (:kycStatus IS NULL OR a.kycStatus = :kycStatus)
        AND (:excludeKycStatus IS NULL OR a.kycStatus <> :excludeKycStatus)
        AND (:green IS NULL OR a.green = :green)
        AND (:status IS NULL OR a.status = :status)
        AND (CAST(:joinedFrom AS timestamp) IS NULL OR a.joinedAt >= :joinedFrom)
        AND (CAST(:joinedToExclusive AS timestamp) IS NULL OR a.joinedAt < :joinedToExclusive)
        """)
    Page<Associate> searchDirectory(
        @Param("search") String search,
        @Param("rankId") UUID rankId,
        @Param("kycStatus") KycStatus kycStatus,
        @Param("excludeKycStatus") KycStatus excludeKycStatus,
        @Param("green") Boolean green,
        @Param("status") AssociateStatus status,
        @Param("joinedFrom") Instant joinedFrom,
        @Param("joinedToExclusive") Instant joinedToExclusive,
        @Param("position") String position,
        Pageable pageable);

    // My Team (associate-scoped): searchDirectory's filters restricted to a caller-supplied id set
    // (the caller's downline, self excluded). Same CAST workarounds as searchDirectory above.
    @Query("""
        SELECT a FROM Associate a
        WHERE a.role = com.plotchain.associate.AssociateRole.ASSOCIATE
        AND a.id IN :ids
        AND (:search IS NULL OR LOWER(a.name) LIKE LOWER(CONCAT('%', CAST(:search AS string), '%'))
             OR LOWER(a.userId) LIKE LOWER(CONCAT('%', CAST(:search AS string), '%')))
        AND (:kycStatus IS NULL OR a.kycStatus = :kycStatus)
        AND (:excludeKycStatus IS NULL OR a.kycStatus <> :excludeKycStatus)
        AND (:green IS NULL OR a.green = :green)
        AND (:status IS NULL OR a.status = :status)
        AND (CAST(:joinedFrom AS timestamp) IS NULL OR a.joinedAt >= :joinedFrom)
        AND (CAST(:joinedToExclusive AS timestamp) IS NULL OR a.joinedAt < :joinedToExclusive)
        """)
    Page<Associate> searchWithinIds(
        @Param("ids") List<UUID> ids,
        @Param("search") String search,
        @Param("kycStatus") KycStatus kycStatus,
        @Param("excludeKycStatus") KycStatus excludeKycStatus,
        @Param("green") Boolean green,
        @Param("status") AssociateStatus status,
        @Param("joinedFrom") Instant joinedFrom,
        @Param("joinedToExclusive") Instant joinedToExclusive,
        Pageable pageable);

    // Row lock so concurrent wrong-password attempts serialize and none is lost.
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT a FROM Associate a WHERE a.id = :id")
    Optional<Associate> findByIdForUpdate(@Param("id") UUID id);
}
