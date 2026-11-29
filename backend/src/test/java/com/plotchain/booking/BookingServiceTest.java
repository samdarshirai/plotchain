package com.plotchain.booking;

import com.plotchain.associate.Associate;
import com.plotchain.associate.AssociateNotFoundException;
import com.plotchain.associate.AssociateRepository;
import com.plotchain.payments.BookingEmiConfig;
import com.plotchain.payments.BookingEmiConfigRepository;
import com.plotchain.projects.Plot;
import com.plotchain.projects.PlotNotFoundException;
import com.plotchain.projects.PlotRepository;
import com.plotchain.projects.ProjectRepository;
import com.plotchain.projects.PlotStatus;
import com.plotchain.projects.PlotType;
import com.plotchain.sales.SaleResponse;
import com.plotchain.sales.SaleService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InOrder;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class BookingServiceTest {

    @Mock PlotRepository plotRepository;
    @Mock ProjectRepository projectRepository;
    @Mock AssociateRepository associateRepository;
    @Mock BookingEmiConfigRepository bookingEmiConfigRepository;
    @Mock PlotBookingRepository plotBookingRepository;
    @Mock EmiInstallmentRepository emiInstallmentRepository;
    @Mock BookingEventRepository bookingEventRepository;
    @Mock SaleService saleService;

    BookingService bookingService;

    private static final UUID PLOT_ID = UUID.randomUUID();
    private static final UUID ASSOCIATE_ID = UUID.randomUUID();
    private static final UUID SPONSOR_ID = UUID.randomUUID();
    private static final Instant NOW = Instant.parse("2026-06-15T10:00:00Z");
    private final Clock clock = Clock.fixed(NOW, ZoneOffset.UTC);

    @BeforeEach
    void setUp() {
        bookingService = new BookingService(
            plotRepository, projectRepository, associateRepository, bookingEmiConfigRepository,
            plotBookingRepository, emiInstallmentRepository, bookingEventRepository, saleService, null, null, clock);
    }

    private PlotBooking bookingWithBuyer() {
        PlotBooking booking = new PlotBooking();
        booking.setId(UUID.randomUUID());
        booking.setPlotId(PLOT_ID);
        booking.setAssociateId(ASSOCIATE_ID);
        booking.setSponsorId(ASSOCIATE_ID);
        booking.setBuyerAssociateId(booking.getAssociateId());
        booking.setTotalAmount(new BigDecimal("600000.00"));
        booking.setInstallmentCount(1);
        booking.setBookedAt(NOW);
        return booking;
    }

    private EmiInstallment installment(int n, String amount, LocalDate due, InstallmentStatus status) {
        EmiInstallment i = new EmiInstallment();
        i.setId(UUID.randomUUID());
        i.setInstallmentNumber(n);
        i.setAmount(new BigDecimal(amount));
        i.setDueDate(due);
        i.setStatus(status);
        return i;
    }

    // getMyBookings batch-loads installments for the whole page and groups them by booking id.
    private static List<EmiInstallment> forBooking(PlotBooking booking, List<EmiInstallment> installments) {
        installments.forEach(i -> i.setBookingId(booking.getId()));
        return installments;
    }

    private void stubOwnPage(PlotBooking booking, List<EmiInstallment> installments) {
        when(plotBookingRepository.findByAssociateIdOrderByBookedAtDesc(eq(ASSOCIATE_ID), any(), any(), any()))
            .thenReturn(new PageImpl<>(List.of(booking), PageRequest.of(0, 20), 1));
        when(emiInstallmentRepository.findByBookingIdInOrderByInstallmentNumberAsc(any()))
            .thenReturn(forBooking(booking, installments));
    }

    @Test
    void getMyBookingsFlagsOnlyPendingInstallmentsDueBeforeTodayUtcAsOverdue() {
        PlotBooking booking = bookingWithBuyer();
        stubOwnPage(booking, List.of(
            installment(1, "100.00", LocalDate.of(2026, 6, 14), InstallmentStatus.PENDING),
            installment(2, "100.00", LocalDate.of(2026, 6, 15), InstallmentStatus.PENDING),
            installment(3, "100.00", LocalDate.of(2026, 1, 1), InstallmentStatus.PAID),
            installment(4, "100.00", LocalDate.of(2026, 1, 1), InstallmentStatus.VOID)));

        BookingResponse r = bookingService.getMyBookings(ASSOCIATE_ID, null, null, 0, 20).bookings().get(0);

        assertThat(r.installments()).extracting(EmiInstallmentResponse::overdue)
            .containsExactly(true, false, false, false);
    }

    @Test
    void getMyBookingsComputesPaidAndDueAmountsAndExposesStatusAndBuyer() {
        PlotBooking booking = bookingWithBuyer();
        EmiInstallment paid = installment(1, "200000.00", LocalDate.of(2026, 7, 1), InstallmentStatus.PAID);
        paid.setPaidAt(NOW);
        stubOwnPage(booking, List.of(
            paid,
            installment(2, "250000.00", LocalDate.of(2026, 8, 1), InstallmentStatus.PENDING),
            installment(3, "150000.00", LocalDate.of(2026, 9, 1), InstallmentStatus.VOID)));
        when(associateRepository.findAllById(any())).thenReturn(List.of(associateWithId(ASSOCIATE_ID)));

        BookingResponse r = bookingService.getMyBookings(ASSOCIATE_ID, null, null, 0, 20).bookings().get(0);

        assertThat(r.status()).isEqualTo(BookingStatus.ACTIVE);
        assertThat(r.buyerName()).isEqualTo("Jane Buyer");
        assertThat(r.paidAmount()).isEqualByComparingTo("200000.00");
        assertThat(r.dueAmount()).isEqualByComparingTo("250000.00");
        assertThat(r.installments().get(0).status()).isEqualTo(InstallmentStatus.PAID);
        assertThat(r.installments().get(0).paidAt()).isEqualTo(NOW);
    }

    private PlotBooking richBooking() {
        PlotBooking booking = bookingWithBuyer();
        booking.setBuyerPhone("9999999999");
        booking.setListPrice(new BigDecimal("650000.00"));
        booking.setDiscount(new BigDecimal("50000.00"));
        booking.setAreaSqft(new BigDecimal("1200.00"));
        booking.setRate(new BigDecimal("541.67"));
        booking.setCancelledAt(NOW);
        Associate a = associateWithId(ASSOCIATE_ID);
        a.setUserId("VP00042");
        when(associateRepository.findAllById(any())).thenReturn(List.of(a));
        return booking;
    }

    @Test
    void getMyBookingsExposesBuyerPhonePriceSnapshotDiscountCancelledAtAndAssociateCode() {
        PlotBooking booking = richBooking();
        stubOwnPage(booking, List.of(installment(1, "100.00", LocalDate.of(2026, 7, 1), InstallmentStatus.PAID)));

        BookingResponse r = bookingService.getMyBookings(ASSOCIATE_ID, null, null, 0, 20).bookings().get(0);

        assertThat(r.buyerPhone()).isEqualTo("9999999999");
        assertThat(r.listPrice()).isEqualByComparingTo("650000.00");
        assertThat(r.discount()).isEqualByComparingTo("50000.00");
        assertThat(r.areaSqft()).isEqualByComparingTo("1200.00");
        assertThat(r.rate()).isEqualByComparingTo("541.67");
        assertThat(r.cancelledAt()).isEqualTo(NOW);
        assertThat(r.associateCode()).isEqualTo("VP00042");
    }

    @Test
    void getTeamBookingsBlanksBuyerPhoneButKeepsRatePricesAreaDiscountAndAssociateCode() {
        PlotBooking booking = richBooking();
        when(plotBookingRepository.findByDownline(eq(ASSOCIATE_ID), eq(null), any(), any(), any()))
            .thenReturn(new PageImpl<>(List.of(booking), PageRequest.of(0, 20), 1));
        when(emiInstallmentRepository.findByBookingIdInOrderByInstallmentNumberAsc(any()))
            .thenReturn(forBooking(booking, List.of()));

        BookingResponse r = bookingService.getTeamBookings(ASSOCIATE_ID, null, null, null, 0, 20).bookings().get(0);

        assertThat(r.buyerPhone()).isNull();
        assertThat(r.rate()).isNotNull();
        assertThat(r.listPrice()).isNotNull();
        assertThat(r.areaSqft()).isNotNull();
        assertThat(r.discount()).isEqualByComparingTo("50000.00");
        assertThat(r.associateCode()).isEqualTo("VP00042");
    }

    @Test
    void getTeamBookingsShowsAssociatePhoneOnlyForCallerAndTheirSponsorees() {
        PlotBooking booking = richBooking();
        Associate a = associateWithId(ASSOCIATE_ID);
        a.setUserId("VP00042");
        a.setPhone("8888888888");
        when(associateRepository.findAllById(any())).thenReturn(List.of(a));
        when(plotBookingRepository.findByDownline(any(), eq(null), any(), any(), any()))
            .thenReturn(new PageImpl<>(List.of(booking), PageRequest.of(0, 20), 1));
        when(emiInstallmentRepository.findByBookingIdInOrderByInstallmentNumberAsc(any()))
            .thenReturn(forBooking(booking, List.of()));
        UUID otherCaller = UUID.randomUUID();

        // seller is neither the caller nor sponsored by them
        assertThat(bookingService.getTeamBookings(otherCaller, null, null, null, 0, 20).bookings().get(0).associatePhone()).isNull();
        // the caller's own booking
        assertThat(bookingService.getTeamBookings(ASSOCIATE_ID, null, null, null, 0, 20).bookings().get(0).associatePhone()).isEqualTo("8888888888");
        // seller directly sponsored by the caller
        a.setSponsorId(otherCaller);
        assertThat(bookingService.getTeamBookings(otherCaller, null, null, null, 0, 20).bookings().get(0).associatePhone()).isEqualTo("8888888888");
    }

    private PlotBooking bookingWithSponsor() {
        PlotBooking booking = richBooking();
        UUID sponsorId = UUID.randomUUID();
        booking.setSponsorId(sponsorId);
        Associate seller = associateWithId(ASSOCIATE_ID);
        seller.setUserId("VP00042");
        Associate sponsor = associateWithId(sponsorId);
        sponsor.setUserId("VP00001");
        sponsor.setName("Sponsor Person");
        sponsor.setPhone("7777777777");
        when(associateRepository.findAllById(any())).thenReturn(List.of(seller, sponsor));
        return booking;
    }

    @Test
    void ownBookingsHideSponsorTeamShowsSponsorIdAndNameAdminKeepsAll() {
        PlotBooking booking = bookingWithSponsor();
        stubOwnPage(booking, List.of());
        when(plotBookingRepository.findByDownline(any(), eq(null), any(), any(), any()))
            .thenReturn(new PageImpl<>(List.of(booking), PageRequest.of(0, 20), 1));
        when(plotBookingRepository.findById(booking.getId())).thenReturn(Optional.of(booking));
        when(emiInstallmentRepository.findByBookingIdInOrderByInstallmentNumberAsc(any())).thenReturn(forBooking(booking, List.of()));
        when(emiInstallmentRepository.findByBookingIdOrderByInstallmentNumberAsc(booking.getId())).thenReturn(List.of());

        BookingResponse mine = bookingService.getMyBookings(ASSOCIATE_ID, null, null, 0, 20).bookings().get(0);
        BookingResponse team = bookingService.getTeamBookings(ASSOCIATE_ID, null, null, null, 0, 20).bookings().get(0);
        BookingResponse admin = bookingService.getBooking(booking.getId());

        assertThat(mine.sponsorCode()).isNull();
        assertThat(mine.sponsorName()).isNull();
        assertThat(mine.sponsorPhone()).isNull();
        // Team / My Sales show who sponsored each sale, but not the sponsor's phone.
        assertThat(team.sponsorCode()).isEqualTo("VP00001");
        assertThat(team.sponsorName()).isEqualTo("Sponsor Person");
        assertThat(team.sponsorPhone()).isNull();
        assertThat(admin.sponsorCode()).isEqualTo("VP00001");
        assertThat(admin.sponsorName()).isEqualTo("Sponsor Person");
    }

    @Test
    void adminGetBookingStillExposesBuyerPhoneAndRate() {
        PlotBooking booking = richBooking();
        when(plotBookingRepository.findById(booking.getId())).thenReturn(Optional.of(booking));
        when(emiInstallmentRepository.findByBookingIdOrderByInstallmentNumberAsc(booking.getId())).thenReturn(List.of());

        BookingResponse r = bookingService.getBooking(booking.getId());

        assertThat(r.buyerPhone()).isEqualTo("9999999999");
        assertThat(r.rate()).isEqualByComparingTo("541.67");
    }

    @Test
    void getMyBookingsDueAmountOfACancelledBookingIsZeroBecauseVoidInstallmentsDoNotCount() {
        PlotBooking booking = bookingWithBuyer();
        booking.setStatus(BookingStatus.CANCELLED);
        stubOwnPage(booking, List.of(
            installment(1, "300000.00", LocalDate.of(2026, 7, 1), InstallmentStatus.VOID),
            installment(2, "300000.00", LocalDate.of(2026, 8, 1), InstallmentStatus.VOID)));

        BookingResponse r = bookingService.getMyBookings(ASSOCIATE_ID, null, null, 0, 20).bookings().get(0);

        assertThat(r.status()).isEqualTo(BookingStatus.CANCELLED);
        assertThat(r.dueAmount()).isEqualByComparingTo("0");
    }

    @Test
    void createBookingResponseIsActiveWithTheTokenEnteredAndTheRestPendingNoneOverdue() {
        stubHappyPathGuardsAndDependencies("600000.00", emiConfig(true, 4));

        BookingResponse r = bookingService.createBooking(requestFor(PLOT_ID, ASSOCIATE_ID, "100000"));

        assertThat(r.status()).isEqualTo(BookingStatus.ACTIVE);
        // Token is ENTERED (unconfirmed) until admin confirms it, so it still counts as due.
        assertThat(r.paidAmount()).isEqualByComparingTo("0");
        assertThat(r.dueAmount()).isEqualByComparingTo("600000.00");
        assertThat(r.installments().get(0).status()).isEqualTo(InstallmentStatus.ENTERED);
        assertThat(r.installments().subList(1, 4))
            .allMatch(i -> i.status() == InstallmentStatus.PENDING && !i.overdue());
    }

    @Test
    void createBookingRejectsATokenAboveThePlotPriceAndDoesNotBookThePlot() {
        when(plotRepository.findByIdForUpdate(PLOT_ID))
            .thenReturn(Optional.of(plotWithStatusAndPrice(PlotStatus.AVAILABLE, "600000.00")));
        lenient().when(associateRepository.findById(ASSOCIATE_ID)).thenReturn(Optional.of(associateWithId(ASSOCIATE_ID)));

        assertThatThrownBy(() -> bookingService.createBooking(requestFor(PLOT_ID, ASSOCIATE_ID, "700000")))
            .isInstanceOf(InvalidTokenAmountException.class);

        verify(plotBookingRepository, never()).save(any());
        verify(plotRepository, never()).save(any());
    }

    @Test
    void createBookingWithATokenEqualToTheTotalIsASingleInstallmentPaidInFull() {
        stubHappyPathGuardsAndDependencies("600000.00", emiConfig(true, 4));

        BookingResponse r = bookingService.createBooking(requestFor(PLOT_ID, ASSOCIATE_ID, "600000.00"));

        assertThat(r.installments()).hasSize(1);
        assertThat(r.installments().get(0).amount()).isEqualByComparingTo("600000.00");
    }

    @Test
    void createBookingRecordsTheTokenAsInstallmentOneEnteredAtBookingTimeWithRefToken() {
        stubHappyPathGuardsAndDependencies("600000.00", emiConfig(true, 4));

        bookingService.createBooking(requestFor(PLOT_ID, ASSOCIATE_ID, "100000"));

        ArgumentCaptor<List<EmiInstallment>> captor = ArgumentCaptor.forClass(List.class);
        verify(emiInstallmentRepository).saveAll(captor.capture());
        EmiInstallment token = captor.getValue().get(0);
        assertThat(token.getInstallmentNumber()).isEqualTo(1);
        assertThat(token.getAmount()).isEqualByComparingTo("100000");
        assertThat(token.getStatus()).isEqualTo(InstallmentStatus.ENTERED);
        assertThat(token.getPaidAt()).isNotNull();
        assertThat(token.getPaymentRef()).isEqualTo("TOKEN");
    }

    @Test
    void createBookingStoresTheTrimmedReceiptNoOnTheTokenInstallment() {
        stubHappyPathGuardsAndDependencies("600000.00", emiConfig(true, 4));

        bookingService.createBooking(tokenRequestWithReceipt("  RCP-77 "));

        assertThat(savedTokenInstallment().getReceiptNo()).isEqualTo("RCP-77");
    }

    @Test
    void createBookingStoresNoReceiptNoWhenItIsBlankOrMissing() {
        stubHappyPathGuardsAndDependencies("600000.00", emiConfig(true, 4));

        bookingService.createBooking(tokenRequestWithReceipt("   "));

        assertThat(savedTokenInstallment().getReceiptNo()).isNull();
    }

    private CreateBookingRequest tokenRequestWithReceipt(String receiptNo) {
        return new CreateBookingRequest(PLOT_ID, ASSOCIATE_ID, "Jane Buyer", "9999999999", new BigDecimal("100000"),
            null, null, PaymentMode.CASH, "T1", null, null, null, null, receiptNo, ASSOCIATE_ID);
    }

    private EmiInstallment savedTokenInstallment() {
        ArgumentCaptor<List<EmiInstallment>> captor = ArgumentCaptor.forClass(List.class);
        verify(emiInstallmentRepository).saveAll(captor.capture());
        return captor.getValue().get(0);
    }

    @Test
    void createBookingSnapshotsPriceAreaRateAndConfirmsNoInstallment() {
        stubHappyPathGuardsAndDependencies("600000.00", emiConfig(true, 4));

        bookingService.createBooking(requestFor(PLOT_ID, ASSOCIATE_ID, "100000"));

        ArgumentCaptor<PlotBooking> bookingCaptor = ArgumentCaptor.forClass(PlotBooking.class);
        verify(plotBookingRepository).save(bookingCaptor.capture());
        PlotBooking booking = bookingCaptor.getValue();
        assertThat(booking.getListPrice()).isEqualByComparingTo("600000.00");
        assertThat(booking.getDiscount()).isEqualByComparingTo("0");
        assertThat(booking.getAreaSqft()).isEqualByComparingTo("1200.00");
        assertThat(booking.getRate()).isEqualByComparingTo("500.00");
        assertThat(booking.getTotalAmount()).isEqualByComparingTo("600000.00");

        ArgumentCaptor<List<EmiInstallment>> captor = ArgumentCaptor.forClass(List.class);
        verify(emiInstallmentRepository).saveAll(captor.capture());
        List<EmiInstallment> schedule = captor.getValue();
        // Even the token waits for admin confirmation.
        assertThat(schedule).allMatch(i -> i.getConfirmedAt() == null && i.getConfirmedBy() == null);
    }

    @Test
    void createBookingWithDiscountStoresListPriceDiscountAndReducedTotalAndSplitsTheReducedBalance() {
        stubHappyPathGuardsAndDependencies("600000.00", emiConfig(true, 4));

        BookingResponse response = bookingService.createBooking(requestWithDiscount("100000", "100000"));

        ArgumentCaptor<PlotBooking> bc = ArgumentCaptor.forClass(PlotBooking.class);
        verify(plotBookingRepository).save(bc.capture());
        PlotBooking b = bc.getValue();
        assertThat(b.getListPrice()).isEqualByComparingTo("600000.00");
        assertThat(b.getDiscount()).isEqualByComparingTo("100000.00");
        assertThat(b.getTotalAmount()).isEqualByComparingTo("500000.00");
        assertThat(response.installments()).extracting(EmiInstallmentResponse::amount)
            .usingComparatorForType(BigDecimal::compareTo, BigDecimal.class)
            .containsExactly(new BigDecimal("100000"), new BigDecimal("133333"),
                new BigDecimal("133333"), new BigDecimal("133334"));
        assertThat(response.totalAmount()).isEqualByComparingTo("500000.00");
    }

    @Test
    void createBookingRejectsADiscountEqualToOrAboveThePlotPriceAndDoesNotBookThePlot() {
        when(plotRepository.findByIdForUpdate(PLOT_ID))
            .thenReturn(Optional.of(plotWithStatusAndPrice(PlotStatus.AVAILABLE, "600000.00")));
        lenient().when(associateRepository.findById(ASSOCIATE_ID)).thenReturn(Optional.of(associateWithId(ASSOCIATE_ID)));

        assertThatThrownBy(() -> bookingService.createBooking(requestWithDiscount("1000", "600000")))
            .isInstanceOf(InvalidDiscountException.class);
        assertThatThrownBy(() -> bookingService.createBooking(requestWithDiscount("1000", "700000")))
            .isInstanceOf(InvalidDiscountException.class);
        verify(plotRepository, never()).save(any());
        verify(plotBookingRepository, never()).save(any());
    }

    @Test
    void createBookingChecksTheTokenAgainstTheDiscountedTotalNotTheListPrice() {
        when(plotRepository.findByIdForUpdate(PLOT_ID))
            .thenReturn(Optional.of(plotWithStatusAndPrice(PlotStatus.AVAILABLE, "600000.00")));
        lenient().when(associateRepository.findById(ASSOCIATE_ID)).thenReturn(Optional.of(associateWithId(ASSOCIATE_ID)));

        assertThatThrownBy(() -> bookingService.createBooking(requestWithDiscount("100001", "500000")))
            .isInstanceOf(InvalidTokenAmountException.class);
        verify(plotBookingRepository, never()).save(any());
    }

    @Test
    void createBookingWithNullDiscountKeepsTotalEqualToListPriceAndDiscountZero() {
        stubHappyPathGuardsAndDependencies("600000.00", emiConfig(true, 4));
        bookingService.createBooking(requestFor(PLOT_ID, ASSOCIATE_ID, "100000"));
        ArgumentCaptor<PlotBooking> bc = ArgumentCaptor.forClass(PlotBooking.class);
        verify(plotBookingRepository).save(bc.capture());
        assertThat(bc.getValue().getDiscount()).isEqualByComparingTo("0");
        assertThat(bc.getValue().getTotalAmount()).isEqualByComparingTo("600000.00");
    }

    @Test
    void createBookingAddsTheBookingExtraPriceToTheTotalAndOverridesThePlotDefault() {
        stubHappyPathGuardsAndDependencies("600000.00", emiConfig(true, 4));

        bookingService.createBooking(new CreateBookingRequest(PLOT_ID, ASSOCIATE_ID, "Jane Buyer", "9999999999",
            new BigDecimal("100000"), new BigDecimal("50000"), new BigDecimal("25000"),
            null, null, null, null, null, null, null, ASSOCIATE_ID));

        ArgumentCaptor<PlotBooking> bc = ArgumentCaptor.forClass(PlotBooking.class);
        verify(plotBookingRepository).save(bc.capture());
        assertThat(bc.getValue().getExtraPrice()).isEqualByComparingTo("25000.00");
        assertThat(bc.getValue().getTotalAmount()).isEqualByComparingTo("575000.00");
    }

    @Test
    void createBookingWithoutExtraPriceUsesThePlotDefault() {
        stubHappyPathGuardsAndDependencies("600000.00", emiConfig(true, 4));

        BookingResponse response = bookingService.createBooking(requestWithDiscount("100000", "0"));

        // test plots default to extra price 0
        assertThat(response.extraPrice()).isEqualByComparingTo("0");
        assertThat(response.totalAmount()).isEqualByComparingTo("600000.00");
    }

    @Test
    void createBookingExtraPercentIsAppliedToTheListPrice() {
        stubHappyPathGuardsAndDependencies("600000.00", emiConfig(true, 4));

        BookingResponse response = bookingService.createBooking(new CreateBookingRequest(PLOT_ID, ASSOCIATE_ID,
            "Jane Buyer", "9999999999", new BigDecimal("100000"), new BigDecimal("50000"), new BigDecimal("1"),
            null, null, null, null, null, new BigDecimal("10"), null, ASSOCIATE_ID));

        // 10% of 600000 = 60000 wins over the flat 1; total = 600000 + 60000 - 50000
        assertThat(response.extraPrice()).isEqualByComparingTo("60000.00");
        assertThat(response.totalAmount()).isEqualByComparingTo("610000.00");
    }

    private CreateBookingRequest requestWithDiscount(String token, String discount) {
        return new CreateBookingRequest(PLOT_ID, ASSOCIATE_ID, "Jane Buyer", "9999999999",
            new BigDecimal(token), new BigDecimal(discount),
            null, null, null, null, null, null, null, null, ASSOCIATE_ID);
    }

    private Plot plotWithStatusAndPrice(PlotStatus status, String price) {
        return new Plot(PLOT_ID, UUID.randomUUID(), "A-101", PlotType.NORMAL,
            new BigDecimal("1200.00"), new BigDecimal("500.00"), new BigDecimal(price), status);
    }

    private CreateBookingRequest requestFor(UUID plotId, UUID associateId) {
        return requestFor(plotId, associateId, "1000");
    }

    private CreateBookingRequest requestFor(UUID plotId, UUID associateId, String token) {
        return new CreateBookingRequest(plotId, associateId, "Jane Buyer", "9999999999", new BigDecimal(token),
            null, null, null, null, null, null, null, null, null, associateId);
    }

    private BookingEmiConfig emiConfig(boolean enabled, int count) {
        BookingEmiConfig config = new BookingEmiConfig();
        config.setEmiEnabled(enabled);
        config.setDefaultInstallmentCount(count);
        return config;
    }

    // Test-fixture note: the associate stub must set its id to ASSOCIATE_ID -- the same
    // "a repository lookup by id returns an entity carrying that id" precedent
    // SaleServiceTest.associateWithPosition establishes -- because BookingService snapshots
    // associate.getId() into PlotBooking.associateId (mirroring Sale.setAssociateId), not the
    // raw request associateId.
    private Associate associateWithId(UUID id) {
        Associate associate = new Associate();
        associate.setId(id);
        associate.setName("Jane Buyer");
        associate.setSponsorId(SPONSOR_ID);
        return associate;
    }

    private void stubHappyPathGuardsAndDependencies(String price, BookingEmiConfig config) {
        when(plotRepository.findByIdForUpdate(PLOT_ID))
            .thenReturn(Optional.of(plotWithStatusAndPrice(PlotStatus.AVAILABLE, price)));
        when(associateRepository.findById(ASSOCIATE_ID)).thenReturn(Optional.of(associateWithId(ASSOCIATE_ID)));
        lenient().when(associateRepository.hasActivationEpin(ASSOCIATE_ID)).thenReturn(true);
        when(bookingEmiConfigRepository.findBySingletonGuardTrue()).thenReturn(Optional.of(config));
        when(plotBookingRepository.save(any())).thenAnswer(inv -> inv.getArgument(0));
        when(emiInstallmentRepository.saveAll(any())).thenAnswer(inv -> inv.getArgument(0));
    }

    private void stubPlotAndBuyer(Associate buyer, boolean hasEpin) {
        when(plotRepository.findByIdForUpdate(PLOT_ID))
            .thenReturn(Optional.of(plotWithStatusAndPrice(PlotStatus.AVAILABLE, "600000.00")));
        lenient().when(associateRepository.findById(ASSOCIATE_ID)).thenReturn(Optional.of(buyer));
        lenient().when(associateRepository.hasActivationEpin(ASSOCIATE_ID)).thenReturn(hasEpin);
    }

    @Test
    void createBookingRejectsBuyerWithoutActivationEpin() {
        stubPlotAndBuyer(associateWithId(ASSOCIATE_ID), false);

        assertThatThrownBy(() -> bookingService.createBooking(requestFor(PLOT_ID, ASSOCIATE_ID)))
            .isInstanceOf(InvalidBuyerException.class);
        verify(plotBookingRepository, never()).save(any());
    }

    @Test
    void createBookingRejectsNonActiveBuyer() {
        Associate pending = associateWithId(ASSOCIATE_ID);
        pending.setStatus(com.plotchain.associate.AssociateStatus.PENDING);
        stubPlotAndBuyer(pending, true);

        assertThatThrownBy(() -> bookingService.createBooking(requestFor(PLOT_ID, ASSOCIATE_ID)))
            .isInstanceOf(InvalidBuyerException.class);
    }

    @Test
    void createBookingRejectsMissingBuyerAssociateId() {
        stubPlotAndBuyer(associateWithId(ASSOCIATE_ID), true);

        assertThatThrownBy(() -> bookingService.createBooking(
            new CreateBookingRequest(PLOT_ID, ASSOCIATE_ID, "Jane Buyer", null, new BigDecimal("1000"))))
            .isInstanceOf(InvalidBuyerException.class);
    }

    @Test
    void createBookingAcquiresTheRowLockOnThePlotViaFindByIdForUpdateNotFindById() {
        stubHappyPathGuardsAndDependencies("600000.00", emiConfig(true, 4));

        bookingService.createBooking(requestFor(PLOT_ID, ASSOCIATE_ID));

        verify(plotRepository).findByIdForUpdate(PLOT_ID);
        verify(plotRepository, never()).findById(any());
    }

    @Test
    void createBookingThrowsPlotNotFoundExceptionWhenThePlotDoesNotExist() {
        when(plotRepository.findByIdForUpdate(PLOT_ID)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> bookingService.createBooking(requestFor(PLOT_ID, ASSOCIATE_ID)))
            .isInstanceOf(PlotNotFoundException.class);

        verify(plotRepository, never()).save(any());
        verify(associateRepository, never()).findById(any());
    }

    @Test
    void createBookingThrowsPlotNotAvailableExceptionWhenThePlotIsAlreadyBooked() {
        when(plotRepository.findByIdForUpdate(PLOT_ID))
            .thenReturn(Optional.of(plotWithStatusAndPrice(PlotStatus.BOOKED, "600000.00")));

        assertThatThrownBy(() -> bookingService.createBooking(requestFor(PLOT_ID, ASSOCIATE_ID)))
            .isInstanceOf(PlotNotAvailableException.class);

        verify(plotRepository, never()).save(any());
        verify(associateRepository, never()).findById(any());
    }

    @Test
    void createBookingThrowsPlotNotAvailableExceptionWhenThePlotIsAlreadySold() {
        when(plotRepository.findByIdForUpdate(PLOT_ID))
            .thenReturn(Optional.of(plotWithStatusAndPrice(PlotStatus.SOLD, "600000.00")));

        assertThatThrownBy(() -> bookingService.createBooking(requestFor(PLOT_ID, ASSOCIATE_ID)))
            .isInstanceOf(PlotNotAvailableException.class);
    }

    @Test
    void createBookingThrowsInvalidBuyerExceptionWhenTheBuyerDoesNotExist() {
        when(plotRepository.findByIdForUpdate(PLOT_ID))
            .thenReturn(Optional.of(plotWithStatusAndPrice(PlotStatus.AVAILABLE, "600000.00")));
        when(associateRepository.findById(ASSOCIATE_ID)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> bookingService.createBooking(requestFor(PLOT_ID, ASSOCIATE_ID)))
            .isInstanceOf(InvalidBuyerException.class);

        verify(plotRepository, never()).save(any());
    }

    @Test
    void createBookingThrowsIllegalStateExceptionWhenTheBookingEmiConfigRowIsMissing() {
        when(plotRepository.findByIdForUpdate(PLOT_ID))
            .thenReturn(Optional.of(plotWithStatusAndPrice(PlotStatus.AVAILABLE, "600000.00")));
        when(associateRepository.findById(ASSOCIATE_ID)).thenReturn(Optional.of(associateWithId(ASSOCIATE_ID)));
        lenient().when(associateRepository.hasActivationEpin(ASSOCIATE_ID)).thenReturn(true);
        when(bookingEmiConfigRepository.findBySingletonGuardTrue()).thenReturn(Optional.empty());

        assertThatThrownBy(() -> bookingService.createBooking(requestFor(PLOT_ID, ASSOCIATE_ID)))
            .isInstanceOf(IllegalStateException.class);

        verify(plotBookingRepository, never()).save(any());
    }

    @Test
    void createBookingPersistsBuyerDetailsAndStartsActive() {
        stubHappyPathGuardsAndDependencies("600000.00", emiConfig(true, 4));

        bookingService.createBooking(requestFor(PLOT_ID, ASSOCIATE_ID));

        ArgumentCaptor<PlotBooking> captor = ArgumentCaptor.forClass(PlotBooking.class);
        verify(plotBookingRepository).save(captor.capture());
        assertThat(captor.getValue().getBuyerAssociateId()).isNotNull();
        // The booking belongs to the buyer; the buyer's own sponsor is stored separately.
        assertThat(captor.getValue().getAssociateId()).isEqualTo(ASSOCIATE_ID);
        assertThat(captor.getValue().getSponsorId()).isEqualTo(SPONSOR_ID);
        assertThat(captor.getValue().getBuyerPhone()).isEqualTo("9999999999");
        assertThat(captor.getValue().getStatus()).isEqualTo(BookingStatus.ACTIVE);
    }

    @Test
    void createBookingStoresABlankBuyerPhoneAsNull() {
        stubHappyPathGuardsAndDependencies("600000.00", emiConfig(true, 4));

        bookingService.createBooking(new CreateBookingRequest(PLOT_ID, ASSOCIATE_ID, "Jane Buyer", "   ", new java.math.BigDecimal("1000"),
            null, null, null, null, null, null, null, null, null, ASSOCIATE_ID));

        ArgumentCaptor<PlotBooking> captor = ArgumentCaptor.forClass(PlotBooking.class);
        verify(plotBookingRepository).save(captor.capture());
        assertThat(captor.getValue().getBuyerPhone()).isNull();
    }

    @Test
    void createBookingStampsBookedAtFromTheInjectedClock() {
        stubHappyPathGuardsAndDependencies("600000.00", emiConfig(true, 4));

        BookingResponse response = bookingService.createBooking(requestFor(PLOT_ID, ASSOCIATE_ID));

        assertThat(response.bookedAt()).isEqualTo(NOW);
    }

    @Test
    void createBookingFlipsThePlotToBooked() {
        stubHappyPathGuardsAndDependencies("600000.00", emiConfig(true, 4));

        bookingService.createBooking(requestFor(PLOT_ID, ASSOCIATE_ID));

        ArgumentCaptor<Plot> captor = ArgumentCaptor.forClass(Plot.class);
        verify(plotRepository).save(captor.capture());
        assertThat(captor.getValue().getStatus()).isEqualTo(PlotStatus.BOOKED);
    }

    @Test
    void createBookingSavesABookingWithTotalAmountAndInstallmentCountSnapshotted() {
        stubHappyPathGuardsAndDependencies("600000.00", emiConfig(true, 4));

        bookingService.createBooking(requestFor(PLOT_ID, ASSOCIATE_ID));

        ArgumentCaptor<PlotBooking> captor = ArgumentCaptor.forClass(PlotBooking.class);
        verify(plotBookingRepository).save(captor.capture());
        PlotBooking saved = captor.getValue();
        assertThat(saved.getPlotId()).isEqualTo(PLOT_ID);
        assertThat(saved.getAssociateId()).isEqualTo(ASSOCIATE_ID);
        assertThat(saved.getTotalAmount()).isEqualByComparingTo("600000.00");
        assertThat(saved.getInstallmentCount()).isEqualTo(4);
        assertThat(saved.getBookedAt()).isNotNull();
    }

    // The token is installment 1; the balance (price - token) splits equally across the other
    // installments (count - 1 of them).
    @Test
    void createBookingSplitsTheBalanceEquallyAfterTheTokenWhenItDividesEvenly() {
        stubHappyPathGuardsAndDependencies("600000.00", emiConfig(true, 4));

        BookingResponse response = bookingService.createBooking(requestFor(PLOT_ID, ASSOCIATE_ID, "150000"));

        assertThat(response.installments()).hasSize(4);
        assertThat(response.installments()).allSatisfy(i ->
            assertThat(i.amount()).isEqualByComparingTo("150000.00"));
        BigDecimal sum = response.installments().stream()
            .map(EmiInstallmentResponse::amount).reduce(BigDecimal.ZERO, BigDecimal::add);
        assertThat(sum).isEqualByComparingTo("600000.00");
    }

    // The DOWN-rounded balance installment times (n - 1) leaves a remainder; the last installment
    // absorbs it so the schedule's total always equals the plot price exactly.
    @Test
    void createBookingLastInstallmentAbsorbsTheRoundingRemainder() {
        stubHappyPathGuardsAndDependencies("100000.00", emiConfig(true, 4));

        BookingResponse response = bookingService.createBooking(requestFor(PLOT_ID, ASSOCIATE_ID, "1.00"));

        assertThat(response.installments()).hasSize(4);
        assertThat(response.installments().get(0).amount()).isEqualByComparingTo("1.00");
        assertThat(response.installments().get(1).amount()).isEqualByComparingTo("33333.00");
        assertThat(response.installments().get(2).amount()).isEqualByComparingTo("33333.00");
        assertThat(response.installments().get(3).amount()).isEqualByComparingTo("33333.00");
        BigDecimal sum = response.installments().stream()
            .map(EmiInstallmentResponse::amount).reduce(BigDecimal.ZERO, BigDecimal::add);
        assertThat(sum).isEqualByComparingTo("100000.00");
    }

    @Test
    void createBookingRoundingRemainderLandsOnTheLastInstallmentNotAnEarlierOne() {
        stubHappyPathGuardsAndDependencies("100000.00", emiConfig(true, 4));

        BookingResponse response = bookingService.createBooking(requestFor(PLOT_ID, ASSOCIATE_ID, "2"));

        assertThat(response.installments().get(1).amount()).isEqualByComparingTo("33332");
        assertThat(response.installments().get(2).amount()).isEqualByComparingTo("33332");
        assertThat(response.installments().get(3).amount()).isEqualByComparingTo("33334");
        BigDecimal sum = response.installments().stream()
            .map(EmiInstallmentResponse::amount).reduce(BigDecimal.ZERO, BigDecimal::add);
        assertThat(sum).isEqualByComparingTo("100000.00");
    }

    // EMI off: the token is still taken, so the schedule is token + one balance installment.
    @Test
    void createBookingGeneratesTheTokenPlusOneBalanceInstallmentWhenEmiIsDisabled() {
        stubHappyPathGuardsAndDependencies("600000.00", emiConfig(false, 4));

        BookingResponse response = bookingService.createBooking(requestFor(PLOT_ID, ASSOCIATE_ID, "100000"));

        assertThat(response.installmentCount()).isEqualTo(2);
        assertThat(response.installments()).hasSize(2);
        assertThat(response.installments().get(0).amount()).isEqualByComparingTo("100000");
        assertThat(response.installments().get(1).amount()).isEqualByComparingTo("500000.00");
        assertThat(response.installments().get(1).installmentNumber()).isEqualTo(2);
    }

    @Test
    void createBookingDueDatesAreTodayForTheTokenThenOneMonthApartFromOneMonthAfterBooking() {
        stubHappyPathGuardsAndDependencies("600000.00", emiConfig(true, 3));

        BookingResponse response = bookingService.createBooking(requestFor(PLOT_ID, ASSOCIATE_ID));

        LocalDate bookedDate = response.bookedAt().atZone(ZoneOffset.UTC).toLocalDate();
        assertThat(response.installments().get(0).dueDate()).isEqualTo(bookedDate);
        assertThat(response.installments().get(1).dueDate()).isEqualTo(bookedDate.plusMonths(1));
        assertThat(response.installments().get(2).dueDate()).isEqualTo(bookedDate.plusMonths(2));
    }

    @Test
    void createBookingInstallmentNumbersAreOneBasedAndSequential() {
        stubHappyPathGuardsAndDependencies("600000.00", emiConfig(true, 3));

        BookingResponse response = bookingService.createBooking(requestFor(PLOT_ID, ASSOCIATE_ID));

        assertThat(response.installments()).extracting(EmiInstallmentResponse::installmentNumber)
            .containsExactly(1, 2, 3);
    }

    @Test
    void createBookingPersistsTheGeneratedScheduleViaSaveAll() {
        stubHappyPathGuardsAndDependencies("600000.00", emiConfig(true, 3));

        bookingService.createBooking(requestFor(PLOT_ID, ASSOCIATE_ID));

        ArgumentCaptor<List<EmiInstallment>> captor = ArgumentCaptor.forClass(List.class);
        verify(emiInstallmentRepository).saveAll(captor.capture());
        assertThat(captor.getValue()).hasSize(3);
        assertThat(captor.getValue()).allSatisfy(i -> assertThat(i.getBookingId()).isNotNull());
    }

    @Test
    void createBookingReturnsAFullyPopulatedBookingResponse() {
        stubHappyPathGuardsAndDependencies("600000.00", emiConfig(true, 4));

        BookingResponse response = bookingService.createBooking(requestFor(PLOT_ID, ASSOCIATE_ID));

        assertThat(response.id()).isNotNull();
        assertThat(response.plotId()).isEqualTo(PLOT_ID);
        assertThat(response.associateId()).isEqualTo(ASSOCIATE_ID);
        assertThat(response.totalAmount()).isEqualByComparingTo("600000.00");
        assertThat(response.installmentCount()).isEqualTo(4);
        assertThat(response.bookedAt()).isNotNull();
        assertThat(response.installments()).hasSize(4);
    }

    @Test
    void getMyBookingsFiltersByTheGivenAssociateIdOnly() {
        PlotBooking booking = new PlotBooking();
        booking.setId(UUID.randomUUID());
        booking.setPlotId(PLOT_ID);
        booking.setAssociateId(ASSOCIATE_ID);
        booking.setSponsorId(ASSOCIATE_ID);
        booking.setTotalAmount(new BigDecimal("600000.00"));
        booking.setInstallmentCount(1);
        booking.setBookedAt(Instant.now());
        when(plotBookingRepository.findByAssociateIdOrderByBookedAtDesc(
            eq(ASSOCIATE_ID), any(), any(), eq(PageRequest.of(0, 20))))
            .thenReturn(new PageImpl<>(List.of(booking), PageRequest.of(0, 20), 1));
        when(emiInstallmentRepository.findByBookingIdInOrderByInstallmentNumberAsc(any()))
            .thenReturn(forBooking(booking, new java.util.ArrayList<>(List.of())));

        AssociateBookingPageResponse response = bookingService.getMyBookings(ASSOCIATE_ID, null, null, 0, 20);

        verify(plotBookingRepository).findByAssociateIdOrderByBookedAtDesc(eq(ASSOCIATE_ID), any(), any(), eq(PageRequest.of(0, 20)));
        assertThat(response.totalElements()).isEqualTo(1);
        assertThat(response.page()).isEqualTo(0);
        assertThat(response.size()).isEqualTo(20);
        assertThat(response.bookings()).hasSize(1);
        assertThat(response.bookings().get(0).id()).isEqualTo(booking.getId());
    }

    @Test
    void getMyBookingsAttachesEachBookingsEmiScheduleFromTheInstallmentRepository() {
        PlotBooking booking = new PlotBooking();
        booking.setId(UUID.randomUUID());
        booking.setPlotId(PLOT_ID);
        booking.setAssociateId(ASSOCIATE_ID);
        booking.setSponsorId(ASSOCIATE_ID);
        booking.setTotalAmount(new BigDecimal("600000.00"));
        booking.setInstallmentCount(2);
        booking.setBookedAt(Instant.now());
        EmiInstallment first = new EmiInstallment();
        first.setInstallmentNumber(1);
        first.setAmount(new BigDecimal("300000.00"));
        first.setDueDate(LocalDate.now().plusMonths(1));
        EmiInstallment second = new EmiInstallment();
        second.setInstallmentNumber(2);
        second.setAmount(new BigDecimal("300000.00"));
        second.setDueDate(LocalDate.now().plusMonths(2));
        when(plotBookingRepository.findByAssociateIdOrderByBookedAtDesc(eq(ASSOCIATE_ID), any(), any(), any()))
            .thenReturn(new PageImpl<>(List.of(booking), PageRequest.of(0, 20), 1));
        when(emiInstallmentRepository.findByBookingIdInOrderByInstallmentNumberAsc(any()))
            .thenReturn(forBooking(booking, new java.util.ArrayList<>(List.of(first, second))));

        AssociateBookingPageResponse response = bookingService.getMyBookings(ASSOCIATE_ID, null, null, 0, 20);

        assertThat(response.bookings().get(0).installments()).hasSize(2);
        assertThat(response.bookings().get(0).installments().get(0).amount()).isEqualByComparingTo("300000.00");
    }

    @Test
    void getMyBookingsReturnsAnEmptyPageWhenTheCallerHasNoBookings() {
        when(plotBookingRepository.findByAssociateIdOrderByBookedAtDesc(eq(ASSOCIATE_ID), any(), any(), any()))
            .thenReturn(new PageImpl<>(List.of()));

        AssociateBookingPageResponse response = bookingService.getMyBookings(ASSOCIATE_ID, null, null, 0, 20);

        assertThat(response.totalElements()).isEqualTo(0);
        assertThat(response.bookings()).isEmpty();
    }

    private static final UUID ACTOR_ID = UUID.randomUUID();

    private PlotBooking lockedBookingWith(EmiInstallment... installments) {
        PlotBooking booking = bookingWithBuyer();
        when(plotBookingRepository.findByIdForUpdate(booking.getId())).thenReturn(Optional.of(booking));
        when(emiInstallmentRepository.findByBookingIdOrderByInstallmentNumberAsc(booking.getId()))
            .thenReturn(List.of(installments));
        return booking;
    }

    private RecordPaymentRequest pay(String amount) {
        return new RecordPaymentRequest(new BigDecimal(amount), "UTR-1", PaymentMode.CASH, null);
    }

    @Test
    void recordPaymentEntersInstallmentStampsFieldsWritesEventAndDoesNotReduceDue() {
        EmiInstallment i1 = installment(1, "100000.00", LocalDate.of(2026, 7, 15), InstallmentStatus.PENDING);
        EmiInstallment i2 = installment(2, "100000.00", LocalDate.of(2026, 8, 15), InstallmentStatus.PENDING);
        PlotBooking booking = lockedBookingWith(i1, i2);

        BookingResponse response = bookingService.recordPayment(booking.getId(), 1, pay("100000"), ACTOR_ID);

        assertThat(i1.getStatus()).isEqualTo(InstallmentStatus.ENTERED);
        assertThat(i1.getPaymentMode()).isEqualTo(PaymentMode.CASH);
        assertThat(i1.getConfirmedAt()).isNull();
        verify(bookingEmiConfigRepository, never()).findBySingletonGuardTrue();
        assertThat(i1.getPaidAt()).isEqualTo(NOW);              // paidAt omitted -> Clock now
        assertThat(i1.getPaymentRef()).isEqualTo("UTR-1");
        assertThat(i1.getRecordedBy()).isEqualTo(ACTOR_ID);
        assertThat(i2.getStatus()).isEqualTo(InstallmentStatus.PENDING);
        verify(emiInstallmentRepository).save(i1);

        ArgumentCaptor<BookingEvent> event = ArgumentCaptor.forClass(BookingEvent.class);
        verify(bookingEventRepository).save(event.capture());
        assertThat(event.getValue().getType()).isEqualTo(BookingEventType.PAID);
        assertThat(event.getValue().getBookingId()).isEqualTo(booking.getId());
        assertThat(event.getValue().getActorId()).isEqualTo(ACTOR_ID);
        assertThat(event.getValue().getCreatedAt()).isEqualTo(NOW);
        assertThat(event.getValue().getDetail()).contains("1").contains("100000").contains("UTR-1");

        assertThat(response.paidAmount()).isEqualByComparingTo("0");
        assertThat(response.dueAmount()).isEqualByComparingTo("200000.00");   // ENTERED must not reduce due
        assertThat(response.installments().get(0).status()).isEqualTo(InstallmentStatus.ENTERED);
        assertThat(response.installments().get(0).paymentMode()).isEqualTo(PaymentMode.CASH);
    }

    @Test
    void recordPaymentUsesSuppliedPaidAtAndTrimsPaymentRef() {
        EmiInstallment i1 = installment(1, "100.00", LocalDate.of(2026, 7, 15), InstallmentStatus.PENDING);
        PlotBooking booking = lockedBookingWith(i1);
        Instant earlier = Instant.parse("2026-06-10T08:00:00Z");

        bookingService.recordPayment(booking.getId(), 1,
            new RecordPaymentRequest(new BigDecimal("100.00"), "  UTR-9  ", PaymentMode.CASH, earlier), ACTOR_ID);

        assertThat(i1.getPaidAt()).isEqualTo(earlier);
        assertThat(i1.getPaymentRef()).isEqualTo("UTR-9");
    }

    // paidAt is the admin's recorded collection date; it is deliberately NOT validated as past/present
    // (backdating and post-dating are both legitimate for cheque/UTR reconciliation). Pins that.
    @Test
    void recordPaymentAcceptsAPaidAtLaterThanTheClock() {
        EmiInstallment i1 = installment(1, "100.00", LocalDate.of(2026, 7, 15), InstallmentStatus.PENDING);
        PlotBooking booking = lockedBookingWith(i1);
        Instant future = NOW.plusSeconds(30L * 24 * 3600);

        bookingService.recordPayment(booking.getId(), 1,
            new RecordPaymentRequest(new BigDecimal("100.00"), "UTR-F", PaymentMode.CASH, future), ACTOR_ID);

        assertThat(i1.getStatus()).isEqualTo(InstallmentStatus.ENTERED);
        assertThat(i1.getPaidAt()).isEqualTo(future);
    }

    @Test
    void recordPaymentDoesNotRequireEarlierInstallmentsToBePaid() {
        EmiInstallment i1 = installment(1, "100.00", LocalDate.of(2026, 7, 15), InstallmentStatus.PENDING);
        EmiInstallment i3 = installment(3, "100.00", LocalDate.of(2026, 9, 15), InstallmentStatus.PENDING);
        PlotBooking booking = lockedBookingWith(i1, i3);

        bookingService.recordPayment(booking.getId(), 3, pay("100.00"), ACTOR_ID);

        assertThat(i3.getStatus()).isEqualTo(InstallmentStatus.ENTERED);
        assertThat(i1.getStatus()).isEqualTo(InstallmentStatus.PENDING);
    }

    @Test
    void recordPaymentOnAPastDueInstallmentClearsItsOverdueFlag() {
        EmiInstallment i1 = installment(1, "100.00", LocalDate.of(2026, 6, 1), InstallmentStatus.PENDING); // before NOW
        PlotBooking booking = lockedBookingWith(i1);

        BookingResponse response = bookingService.recordPayment(booking.getId(), 1, pay("100.00"), ACTOR_ID);

        assertThat(response.installments().get(0).overdue()).isFalse();
    }

    @Test
    void recordPaymentOnUnknownBookingIs404AndWritesNothing() {
        UUID id = UUID.randomUUID();
        when(plotBookingRepository.findByIdForUpdate(id)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> bookingService.recordPayment(id, 1, pay("1"), ACTOR_ID))
            .isInstanceOf(BookingNotFoundException.class);
        verify(bookingEventRepository, never()).save(any());
        verify(emiInstallmentRepository, never()).save(any());
    }

    @Test
    void recordPaymentOnNonActiveBookingIs409BeforeLookingAtInstallments() {
        for (BookingStatus status : List.of(BookingStatus.CONFIRMED, BookingStatus.CANCELLED)) {
            PlotBooking booking = bookingWithBuyer();
            booking.setStatus(status);
            when(plotBookingRepository.findByIdForUpdate(booking.getId())).thenReturn(Optional.of(booking));

            assertThatThrownBy(() -> bookingService.recordPayment(booking.getId(), 1, pay("1"), ACTOR_ID))
                .isInstanceOf(BookingNotActiveException.class);
        }
        verify(emiInstallmentRepository, never()).findByBookingIdOrderByInstallmentNumberAsc(any());
        verify(bookingEventRepository, never()).save(any());
    }

    @Test
    void recordPaymentOnUnknownInstallmentNumberIs404() {
        PlotBooking booking = lockedBookingWith(
            installment(1, "100.00", LocalDate.of(2026, 7, 15), InstallmentStatus.PENDING));

        assertThatThrownBy(() -> bookingService.recordPayment(booking.getId(), 9, pay("100.00"), ACTOR_ID))
            .isInstanceOf(InstallmentNotFoundException.class);
        verify(bookingEventRepository, never()).save(any());
    }

    @Test
    void recordPaymentOnEnteredPaidOrVoidInstallmentIs409AndLeavesItUntouched() {
        for (InstallmentStatus status : List.of(InstallmentStatus.PAID, InstallmentStatus.VOID, InstallmentStatus.ENTERED)) {
            EmiInstallment i1 = installment(1, "100.00", LocalDate.of(2026, 7, 15), status);
            i1.setPaymentRef("original");
            PlotBooking booking = lockedBookingWith(i1);

            assertThatThrownBy(() -> bookingService.recordPayment(booking.getId(), 1, pay("100.00"), ACTOR_ID))
                .isInstanceOf(InstallmentNotPayableException.class);
            assertThat(i1.getStatus()).isEqualTo(status);
            assertThat(i1.getPaymentRef()).isEqualTo("original");
        }
        verify(bookingEventRepository, never()).save(any());
    }

    @Test
    void recordPaymentWithWrongAmountIs400AndLeavesInstallmentPending() {
        EmiInstallment i1 = installment(1, "100000.00", LocalDate.of(2026, 7, 15), InstallmentStatus.PENDING);
        PlotBooking booking = lockedBookingWith(i1);

        assertThatThrownBy(() -> bookingService.recordPayment(booking.getId(), 1, pay("99999.99"), ACTOR_ID))
            .isInstanceOf(PaymentAmountMismatchException.class);
        assertThat(i1.getStatus()).isEqualTo(InstallmentStatus.PENDING);
        assertThat(i1.getRecordedBy()).isNull();
        verify(emiInstallmentRepository, never()).save(any());
        verify(bookingEventRepository, never()).save(any());
    }

    private Plot plotWithStatus(PlotStatus status) {
        return new Plot(PLOT_ID, UUID.randomUUID(), "A-101", PlotType.NORMAL,
            new BigDecimal("1200.00"), new BigDecimal("500.00"), new BigDecimal("600000.00"), status);
    }

    private SaleResponse saleResponse(UUID saleId) {
        return new SaleResponse(saleId, PLOT_ID, ASSOCIATE_ID, "Jane Buyer", null, null,
            new BigDecimal("600000.00"), UUID.randomUUID(), "L", "RECORDED", null, NOW,
            "A-101", "Green Valley", "u1", "Test Associate", "note");
    }

    // 4 installments of 150000.00 against the fixture total of 600000.00.
    private EmiInstallment[] fourInstallments(InstallmentStatus... statuses) {
        EmiInstallment[] rows = new EmiInstallment[4];
        for (int n = 1; n <= 4; n++) {
            rows[n - 1] = installment(n, "150000.00", LocalDate.of(2026, 6 + n, 15), statuses[n - 1]);
        }
        return rows;
    }

    // Payment confirmation credits a Sale per installment; the plot is only locked when the payment
    // completes the booking, otherwise it is read unlocked.
    private void stubPlot(PlotStatus plotStatus) {
        Plot plot = plotWithStatus(plotStatus);
        lenient().when(plotRepository.findById(PLOT_ID)).thenReturn(Optional.of(plot));
        lenient().when(plotRepository.findByIdForUpdate(PLOT_ID)).thenReturn(Optional.of(plot));
        lenient().when(saleService.recordInstallmentPayment(any(), any(), anyInt(), any(), any(), any(), any(), any(), anyBoolean()))
            .thenReturn(saleResponse(UUID.randomUUID()));
    }

    // ---- U2: confirmPayment (single) ----

    private List<BookingEvent> savedEvents(int times) {
        ArgumentCaptor<BookingEvent> events = ArgumentCaptor.forClass(BookingEvent.class);
        verify(bookingEventRepository, times(times)).save(events.capture());
        return events.getAllValues();
    }

    @Test
    void confirmPaymentMarksEnteredInstallmentPaidStampsConfirmedAtAndByAndWritesPayConfirmedEvent() {
        stubPlot(PlotStatus.BOOKED);
        EmiInstallment i1 = installment(1, "100000.00", LocalDate.of(2026, 7, 15), InstallmentStatus.ENTERED);
        i1.setPaymentRef("UTR-1");
        EmiInstallment i2 = installment(2, "100000.00", LocalDate.of(2026, 8, 15), InstallmentStatus.PENDING);
        PlotBooking booking = lockedBookingWith(i1, i2);

        BookingResponse response = bookingService.confirmPayment(booking.getId(), 1, ACTOR_ID);

        assertThat(i1.getStatus()).isEqualTo(InstallmentStatus.PAID);
        assertThat(i1.getConfirmedAt()).isEqualTo(NOW);
        assertThat(i1.getConfirmedBy()).isEqualTo(ACTOR_ID);
        verify(emiInstallmentRepository).save(i1);
        List<BookingEvent> events = savedEvents(1);
        assertThat(events.get(0).getType()).isEqualTo(BookingEventType.PAY_CONFIRMED);
        assertThat(events.get(0).getActorId()).isEqualTo(ACTOR_ID);
        assertThat(events.get(0).getDetail()).contains("1").contains("100000").contains("UTR-1");
        assertThat(response.paidAmount()).isEqualByComparingTo("100000.00");
        assertThat(response.dueAmount()).isEqualByComparingTo("100000.00");
        // business/income credited for exactly this payment; plot stays BOOKED (installment 2 still pending)
        verify(saleService).recordInstallmentPayment(eq(booking.getId()), any(), eq(1), eq(ASSOCIATE_ID),
            eq(booking.getBuyerAssociateId()), any(), eq(new BigDecimal("100000.00")), any(Plot.class), eq(false));
        assertThat(booking.getStatus()).isEqualTo(BookingStatus.ACTIVE);
    }

    @Test
    void confirmPaymentOnAnUnenteredInstallmentIs409() {
        for (InstallmentStatus status : List.of(InstallmentStatus.PENDING, InstallmentStatus.PAID, InstallmentStatus.VOID)) {
            EmiInstallment i1 = installment(1, "100.00", LocalDate.of(2026, 7, 15), status);
            PlotBooking booking = lockedBookingWith(i1);

            assertThatThrownBy(() -> bookingService.confirmPayment(booking.getId(), 1, ACTOR_ID))
                .isInstanceOf(InstallmentNotEnteredException.class);
            assertThat(i1.getStatus()).isEqualTo(status);
        }
        verify(bookingEventRepository, never()).save(any());
        verify(emiInstallmentRepository, never()).save(any());
    }

    @Test
    void confirmPaymentOnACancelledBookingIs409AndUnknownBookingOrInstallmentIs404() {
        PlotBooking cancelled = bookingWithBuyer();
        cancelled.setStatus(BookingStatus.CANCELLED);
        when(plotBookingRepository.findByIdForUpdate(cancelled.getId())).thenReturn(Optional.of(cancelled));
        assertThatThrownBy(() -> bookingService.confirmPayment(cancelled.getId(), 1, ACTOR_ID))
            .isInstanceOf(BookingNotActiveException.class);

        UUID missing = UUID.randomUUID();
        when(plotBookingRepository.findByIdForUpdate(missing)).thenReturn(Optional.empty());
        assertThatThrownBy(() -> bookingService.confirmPayment(missing, 1, ACTOR_ID))
            .isInstanceOf(BookingNotFoundException.class);

        PlotBooking booking = lockedBookingWith(
            installment(1, "100.00", LocalDate.of(2026, 7, 15), InstallmentStatus.ENTERED));
        assertThatThrownBy(() -> bookingService.confirmPayment(booking.getId(), 9, ACTOR_ID))
            .isInstanceOf(InstallmentNotFoundException.class);

        verify(bookingEventRepository, never()).save(any());
        verify(emiInstallmentRepository, never()).save(any());
    }

    @Test
    void confirmPaymentOnAConfirmedBookingPromotesToPaidWithoutReconfirming() {
        EmiInstallment i2 = installment(2, "100.00", LocalDate.of(2026, 8, 15), InstallmentStatus.ENTERED);
        PlotBooking booking = lockedBookingWith(i2);
        booking.setStatus(BookingStatus.CONFIRMED);

        bookingService.confirmPayment(booking.getId(), 2, ACTOR_ID);

        assertThat(i2.getStatus()).isEqualTo(InstallmentStatus.PAID);
        assertThat(savedEvents(1).get(0).getType()).isEqualTo(BookingEventType.PAY_CONFIRMED);
        verifyNoInteractions(saleService);
        verify(plotRepository, never()).findByIdForUpdate(any());
        verify(bookingEmiConfigRepository, never()).findBySingletonGuardTrue();
        assertThat(booking.getStatus()).isEqualTo(BookingStatus.CONFIRMED);
    }

    @Test
    void confirmPaymentThatCompletesTheBookingConfirmsItLocksThePlotAndMarksItSold() {
        stubPlot(PlotStatus.BOOKED);
        EmiInstallment[] rows = fourInstallments(InstallmentStatus.PAID, InstallmentStatus.PAID,
            InstallmentStatus.PAID, InstallmentStatus.ENTERED);
        PlotBooking booking = lockedBookingWith(rows);

        BookingResponse response = bookingService.confirmPayment(booking.getId(), 4, ACTOR_ID);

        assertThat(response.status()).isEqualTo(BookingStatus.CONFIRMED);
        assertThat(booking.getConfirmedAt()).isEqualTo(NOW);
        verify(saleService).recordInstallmentPayment(eq(booking.getId()), any(), eq(4), eq(ASSOCIATE_ID),
            any(), any(), eq(new BigDecimal("150000.00")), any(Plot.class), eq(true));
        assertThat(savedEvents(2)).extracting(BookingEvent::getType)
            .containsExactly(BookingEventType.PAY_CONFIRMED, BookingEventType.CONFIRMED);
    }

    @Test
    void completingPaymentOnAPlotThatIsNoLongerBookedThrowsPlotNotAvailable() {
        stubPlot(PlotStatus.AVAILABLE);
        EmiInstallment[] rows = fourInstallments(InstallmentStatus.PAID, InstallmentStatus.PAID,
            InstallmentStatus.PAID, InstallmentStatus.ENTERED);
        PlotBooking booking = lockedBookingWith(rows);

        assertThatThrownBy(() -> bookingService.confirmPayment(booking.getId(), 4, ACTOR_ID))
            .isInstanceOf(PlotNotAvailableException.class);
        verify(saleService, never()).recordInstallmentPayment(any(), any(), anyInt(), any(), any(), any(), any(), any(), anyBoolean());
    }

    @Test
    void toResponseTreatsEnteredAsDueNotOverdueAndPendingPastDueAsOverdue() {
        PlotBooking booking = bookingWithBuyer();
        LocalDate past = LocalDate.of(2026, 6, 1);

        BookingResponse r = bookingService.toResponse(booking, List.of(
            installment(1, "100.00", past, InstallmentStatus.ENTERED),
            installment(2, "100.00", past, InstallmentStatus.PENDING)));

        assertThat(r.installments()).extracting(EmiInstallmentResponse::overdue).containsExactly(false, true);
        assertThat(r.dueAmount()).isEqualByComparingTo("200.00");
        assertThat(r.paidAmount()).isEqualByComparingTo("0");
    }

    // ---- U2: confirmPayments (bulk) ----

    private PlotBooking lockedBookingWithId(UUID id, EmiInstallment... installments) {
        PlotBooking booking = bookingWithBuyer();
        booking.setId(id);
        when(plotBookingRepository.findByIdForUpdate(id)).thenReturn(Optional.of(booking));
        when(emiInstallmentRepository.findByBookingIdOrderByInstallmentNumberAsc(id)).thenReturn(List.of(installments));
        return booking;
    }

    private static UUID[] twoIdsLowHigh() {
        UUID a = UUID.randomUUID();
        UUID b = UUID.randomUUID();
        return a.compareTo(b) < 0 ? new UUID[] {a, b} : new UUID[] {b, a};
    }

    private EmiInstallment entered(int n) {
        return installment(n, "100.00", LocalDate.of(2026, 7, 15), InstallmentStatus.ENTERED);
    }

    @Test
    void bulkConfirmLocksBookingsInAscendingIdOrderRegardlessOfRequestOrderAndReturnsOneResponsePerBooking() {
        stubPlot(PlotStatus.BOOKED);
        UUID[] ids = twoIdsLowHigh();
        lockedBookingWithId(ids[0], entered(1));
        lockedBookingWithId(ids[1], entered(1), entered(2));

        List<BookingResponse> out = bookingService.confirmPayments(List.of(
            new PaymentRef(ids[1], 2), new PaymentRef(ids[0], 1), new PaymentRef(ids[1], 1)), ACTOR_ID);

        InOrder order = inOrder(plotBookingRepository);
        order.verify(plotBookingRepository).findByIdForUpdate(ids[0]);
        order.verify(plotBookingRepository).findByIdForUpdate(ids[1]);
        verify(plotBookingRepository, times(1)).findByIdForUpdate(ids[0]);
        verify(plotBookingRepository, times(1)).findByIdForUpdate(ids[1]);
        assertThat(out).extracting(BookingResponse::id).containsExactly(ids[0], ids[1]);
        assertThat(savedEvents(5)).extracting(BookingEvent::getType).containsExactlyInAnyOrder(
            BookingEventType.PAY_CONFIRMED, BookingEventType.PAY_CONFIRMED, BookingEventType.PAY_CONFIRMED,
            BookingEventType.CONFIRMED, BookingEventType.CONFIRMED);
    }

    @Test
    void bulkConfirmTwoInstallmentsOfOneBookingCreditsOneSaleEachAndOnlyTheLastCompletes() {
        stubPlot(PlotStatus.BOOKED);
        EmiInstallment[] rows = fourInstallments(InstallmentStatus.PAID, InstallmentStatus.PAID,
            InstallmentStatus.ENTERED, InstallmentStatus.ENTERED);
        PlotBooking booking = lockedBookingWith(rows);

        List<BookingResponse> out = bookingService.confirmPayments(
            List.of(new PaymentRef(booking.getId(), 3), new PaymentRef(booking.getId(), 4)), ACTOR_ID);

        assertThat(out).hasSize(1);
        assertThat(out.get(0).status()).isEqualTo(BookingStatus.CONFIRMED);
        verify(saleService).recordInstallmentPayment(any(), any(), eq(3), any(), any(), any(), any(), any(), eq(false));
        verify(saleService).recordInstallmentPayment(any(), any(), eq(4), any(), any(), any(), any(), any(), eq(true));
        assertThat(savedEvents(3)).extracting(BookingEvent::getType)
            .containsExactly(BookingEventType.PAY_CONFIRMED, BookingEventType.PAY_CONFIRMED, BookingEventType.CONFIRMED);
    }

    @Test
    void bulkConfirmFailsOnFirstOffendingItemAndMessageNamesIt() {
        stubPlot(PlotStatus.BOOKED);
        UUID[] ids = twoIdsLowHigh();
        lockedBookingWithId(ids[0], entered(1));
        lockedBookingWithId(ids[1], installment(3, "100.00", LocalDate.of(2026, 7, 15), InstallmentStatus.PENDING));

        assertThatThrownBy(() -> bookingService.confirmPayments(
                List.of(new PaymentRef(ids[0], 1), new PaymentRef(ids[1], 3)), ACTOR_ID))
            .isInstanceOf(InstallmentNotEnteredException.class)
            .hasMessageContaining(ids[1].toString()).hasMessageContaining("3");
    }

    @Test
    void bulkConfirmRejectsDuplicateItemsBeforeTouchingAnyRepository() {
        UUID id = UUID.randomUUID();

        assertThatThrownBy(() -> bookingService.confirmPayments(
                List.of(new PaymentRef(id, 1), new PaymentRef(id, 1)), ACTOR_ID))
            .isInstanceOf(DuplicatePaymentRefException.class);

        verifyNoInteractions(plotBookingRepository, emiInstallmentRepository, bookingEventRepository);
    }

    @Test
    void bulkConfirmOfAMissingBookingIs404() {
        UUID id = UUID.randomUUID();
        when(plotBookingRepository.findByIdForUpdate(id)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> bookingService.confirmPayments(List.of(new PaymentRef(id, 1)), ACTOR_ID))
            .isInstanceOf(BookingNotFoundException.class);
    }

    @Test
    void payOnANonActiveBookingIs409AndNeverReadsConfigOrConfirms() {
        PlotBooking booking = bookingWithBuyer();
        booking.setStatus(BookingStatus.CONFIRMED);
        when(plotBookingRepository.findByIdForUpdate(booking.getId())).thenReturn(Optional.of(booking));

        assertThatThrownBy(() -> bookingService.recordPayment(booking.getId(), 1, pay("1"), ACTOR_ID))
            .isInstanceOf(BookingNotActiveException.class);

        verifyNoInteractions(bookingEmiConfigRepository, plotRepository, saleService, bookingEventRepository);
    }

    @Test
    void missingPlotOrAssociateYieldsNullLabelsNotAnException() {
        PlotBooking booking = bookingWithBuyer();   // plotRepository/projectRepository/associateRepository mocks return empty

        BookingResponse response = bookingService.toResponse(booking, List.of());

        assertThat(response.plotNo()).isNull();
        assertThat(response.projectName()).isNull();
        assertThat(response.associateName()).isNull();
    }
}
