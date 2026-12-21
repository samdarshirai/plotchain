package com.plotchain.advanceloan;

import com.plotchain.associate.Associate;
import com.plotchain.associate.AssociateRepository;
import com.plotchain.associate.AssociateRole;
import com.plotchain.associate.KycStatus;
import com.plotchain.cycle.Cycle;
import com.plotchain.cycle.CycleRepository;
import com.plotchain.cycle.CycleStatus;
import com.plotchain.expense.PayMode;
import com.plotchain.rank.RankTier;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;
import org.springframework.boot.test.autoconfigure.orm.jpa.TestEntityManager;
import org.springframework.test.context.ActiveProfiles;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

@DataJpaTest
@ActiveProfiles("test")
class LoanRepaymentRepositoryTest {

    @Autowired LoanRepaymentRepository repayments;
    @Autowired AdvanceLoanRepository loans;
    @Autowired AssociateRepository associates;
    @Autowired CycleRepository cycles;
    @Autowired TestEntityManager em;

    Cycle closed;
    Cycle open;
    LoanRepayment inClosed;
    LoanRepayment inOpen;
    LoanRepayment beforeAll;

    @BeforeEach
    void setUp() {
        RankTier rank = new RankTier(UUID.randomUUID(), "Sales Associate", 1, BigDecimal.valueOf(10000));
        em.persist(rank);
        Associate a = new Associate();
        a.setId(UUID.randomUUID());
        a.setName("Asha");
        a.setPhone("9999999999");
        a.setRankId(rank.getId());
        a.setKycStatus(KycStatus.VERIFIED);
        a.setJoinedAt(Instant.now());
        a.setCumulativeMatchedVolume(BigDecimal.ZERO);
        a.setUserId("VP00001");
        a.setEmail("asha@test.local");
        a.setPasswordHash("$2y$10$m1anhr1Y8va62ZGafTcLOODFQNYTpJDdbbnuriSLpRSELJIkV8J5C");
        a.setRole(AssociateRole.ASSOCIATE);
        associates.save(a);
        AdvanceLoan loan = loans.save(new AdvanceLoan(UUID.randomUUID(), a.getId(), LocalDate.of(2026, 9, 1), new BigDecimal("1000"),
            BigDecimal.ZERO, PayMode.CASH, null, null, null));
        closed = cycle(LocalDate.of(2026, 10, 1), LocalDate.of(2026, 10, 15), CycleStatus.CLOSED);
        open = cycle(LocalDate.of(2026, 10, 16), null, CycleStatus.OPEN);
        inClosed = repayments.save(repayment(loan, "RCP-1", LocalDate.of(2026, 10, 15)));
        inOpen = repayments.save(repayment(loan, "RCP-2", LocalDate.of(2026, 11, 20)));
        beforeAll = repayments.save(repayment(loan, "RCP-3", LocalDate.of(2026, 9, 30)));
        em.flush();
    }

    private Cycle cycle(LocalDate start, LocalDate end, CycleStatus status) {
        Cycle c = new Cycle();
        c.setId(UUID.randomUUID());
        c.setPeriodStart(start);
        c.setPeriodEnd(end);
        c.setStatus(status);
        return cycles.save(c);
    }

    private LoanRepayment repayment(AdvanceLoan loan, String receipt, LocalDate date) {
        return new LoanRepayment(UUID.randomUUID(), loan.getId(), receipt, date, new BigDecimal("100"), PayMode.UPI, null, null);
    }

    private static final LocalDate MIN = LocalDate.of(1970, 1, 1);
    private static final LocalDate MAX = LocalDate.of(9999, 12, 31);

    @Test
    void closedCycleKeepsOnlyPaymentsInsideItsPeriodInclusive() {
        assertThat(repayments.searchInCycle(closed.getId(), MIN, MAX, "%")).extracting(LoanRepayment::getReceiptNo).containsExactly("RCP-1");
    }

    @Test
    void openEndedCycleKeepsEverythingFromItsStart() {
        assertThat(repayments.searchInCycle(open.getId(), MIN, MAX, "%")).extracting(LoanRepayment::getReceiptNo).containsExactly("RCP-2");
    }

    @Test
    void unknownCycleMatchesNothing() {
        assertThat(repayments.searchInCycle(UUID.randomUUID(), MIN, MAX, "%")).isEmpty();
    }

    @Test
    void cycleCombinesWithDateRangeAndSearch() {
        assertThat(repayments.searchInCycle(closed.getId(), LocalDate.of(2026, 10, 16), MAX, "%")).isEmpty();
        assertThat(repayments.searchInCycle(closed.getId(), MIN, MAX, "%asha%")).hasSize(1);
        assertThat(repayments.searchInCycle(closed.getId(), MIN, MAX, "%nobody%")).isEmpty();
    }

    @Test
    void searchWithoutCycleStillReturnsEverything() {
        assertThat(repayments.search(MIN, MAX, "%")).hasSize(3);
    }
}
