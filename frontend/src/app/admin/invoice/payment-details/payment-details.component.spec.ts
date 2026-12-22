import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { PaymentDetailsComponent } from './payment-details.component';

describe('PaymentDetailsComponent', () => {
  let fixture: ComponentFixture<PaymentDetailsComponent>;
  let httpMock: HttpTestingController;
  const row = { id: 'r1', loanId: 'l1', receiptNo: 'RCP-000001', paymentDate: '2026-10-02', associateId: 'a1', associateUserId: 'VP00001',
    associateName: 'Asha', associatePhone: '9999999999', amount: 250, payMode: 'UPI', bankName: 'HDFC', txnNo: 'T1' };

  const cycle = { id: 'c1', periodStart: '2026-10-01', periodEnd: '2026-10-15', status: 'CLOSED' };
  const openCycle = { id: 'c2', periodStart: '2026-10-16', periodEnd: null, status: 'OPEN' };

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [PaymentDetailsComponent, HttpClientTestingModule, TranslateModule.forRoot()], providers: [provideRouter([])] });
    fixture = TestBed.createComponent(PaymentDetailsComponent);
    httpMock = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    httpMock.expectOne(r => r.url === '/api/admin/cycles').flush({ cycles: [cycle, openCycle], page: 0, size: 100, totalElements: 2 });
    httpMock.expectOne(r => r.url === '/api/admin/loan-repayments').flush([row]);
    fixture.detectChanges();
  });

  afterEach(() => httpMock.verify());

  it('rendersAllColumnsIncludingPaymentTypeAndPrintLink', () => {
    const el = fixture.nativeElement as HTMLElement;
    ['RCP-000001', 'VP00001', 'Asha', '9999999999', 'HDFC', 'T1', 'admin.invoicePayments.paymentTypeLoanRepayment'].forEach(s => expect(el.textContent).toContain(s));
    expect(el.querySelector('a.invoice-payments__print')?.getAttribute('href')).toContain('/admin/settings/payment-details/receipt/r1');
  });

  it('labelsEveryCellForStackedCardLayout', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('table.editable-table')).not.toBeNull();
    const tds = el.querySelectorAll('tbody td');
    expect(tds.length).toBe(12);
    tds.forEach(td => expect(td.getAttribute('data-label')).toContain('admin.invoicePayments.'));
  });

  it('ignoresStaleResponse', () => {
    const c = fixture.componentInstance;
    c.apply();
    const first = httpMock.expectOne(r => r.url === '/api/admin/loan-repayments');
    c.apply();
    const second = httpMock.expectOne(r => r.url === '/api/admin/loan-repayments');
    second.flush([{ ...row, receiptNo: 'NEW' }]);
    expect(first.cancelled).toBeTrue();
    expect(c.rows.map(r => r.receiptNo)).toEqual(['NEW']);
  });

  it('refetchesWithSearchAndDateParams', () => {
    const c = fixture.componentInstance;
    c.filters.patchValue({ from: '2026-10-01', to: '2026-10-31', q: 'asha' });
    c.apply();
    const req = httpMock.expectOne(r => r.url === '/api/admin/loan-repayments');
    expect(req.request.params.get('q')).toBe('asha');
    expect(req.request.params.get('from')).toBe('2026-10-01');
    req.flush([]);
  });

  it('blocksFromAfterToClientSide', () => {
    const c = fixture.componentInstance;
    c.filters.patchValue({ from: '2026-10-31', to: '2026-10-01' });
    c.apply();
    httpMock.expectNone(r => r.url === '/api/admin/loan-repayments');
    expect(c.filterError).toBeTrue();
  });

  it('putsTheTableInAFlushCardSoItFillsTheBox', () => {
    const table = (fixture.nativeElement as HTMLElement).querySelector('table.invoice-payments__table')!;
    expect(table.parentElement!.classList).toContain('invoice-payments__table-card');
  });

  it('printIsAMaroonPrimaryButtonNotTheGreySecondaryVariant', () => {
    const link = (fixture.nativeElement as HTMLElement).querySelector('a.invoice-payments__print')!;
    expect(link.classList).toContain('brand-button');
    expect(link.classList).not.toContain('brand-button--secondary');
  });

  it('stepsTheAmountFontDownForVeryLongAmountsSoTheWholeNumberShows', () => {
    const c = fixture.componentInstance;
    c.filters.patchValue({ q: 'x' });
    c.apply();
    httpMock.expectOne(r => r.url === '/api/admin/loan-repayments').flush([
      { ...row, id: 'a', amount: 999999 },
      { ...row, id: 'b', amount: 999999999 },
      { ...row, id: 'c', amount: 999999999999 }
    ]);
    fixture.detectChanges();
    const amountCell = (i: number) => (fixture.nativeElement as HTMLElement).querySelectorAll('tbody tr')[i].querySelectorAll('td')[7];
    expect(amountCell(0).className).not.toContain('editable-table__cell--fit');
    expect(amountCell(1).classList).toContain('editable-table__cell--fit-md');
    expect(amountCell(2).classList).toContain('editable-table__cell--fit-sm');
  });

  it('showsACycleFilterInTheFilterRowWithAllCyclesAndEveryCycle', () => {
    const el = fixture.nativeElement as HTMLElement;
    const select = el.querySelector('form.invoice-payments__filters .invoice-payments__field select') as HTMLSelectElement;
    expect(select).not.toBeNull();
    expect(Array.from(select.options).map(o => o.value)).toEqual(['', 'c1', 'c2']);
    expect(select.options[1].textContent).toContain('Oct 1, 2026');
  });

  it('givesTheCycleFilterTheSameBoxHeightAndLeftIndentAsTheOtherFilters', () => {
    const el = fixture.nativeElement as HTMLElement;
    const controls = Array.from(el.querySelectorAll<HTMLElement>('.invoice-payments__field input, .invoice-payments__field select'));
    expect(controls.length).toBe(4);
    expect(new Set(controls.map(c => c.offsetHeight))).toEqual(new Set([44]));
    expect(new Set(controls.map(c => getComputedStyle(c).paddingLeft))).toEqual(new Set(['12px']));
  });

  it('selectingACycleRefetchesWithThatCycleId', () => {
    const select = (fixture.nativeElement as HTMLElement).querySelector('#invoice-payments-cycle') as HTMLSelectElement;
    select.value = 'c1';
    select.dispatchEvent(new Event('input'));
    select.dispatchEvent(new Event('change'));
    const req = httpMock.expectOne(r => r.url === '/api/admin/loan-repayments');
    expect(req.request.params.get('cycleId')).toBe('c1');
    req.flush([{ ...row, receiptNo: 'IN-CYCLE' }]);
    expect(fixture.componentInstance.rows.map(r => r.receiptNo)).toEqual(['IN-CYCLE']);
  });

  it('noCycleSelectedSendsNoCycleIdParam', () => {
    fixture.componentInstance.apply();
    const req = httpMock.expectOne(r => r.url === '/api/admin/loan-repayments');
    expect(req.request.params.has('cycleId')).toBeFalse();
    req.flush([]);
  });

  it('showsNoCycleErrorWhenTheCyclesLoad', () => {
    expect((fixture.nativeElement as HTMLElement).querySelector('app-inline-banner')).toBeNull();
  });

  it('tellsTheAdminWhenTheCycleListFailsToLoadAndKeepsThePaymentsUsable', () => {
    const failed = TestBed.createComponent(PaymentDetailsComponent);
    failed.detectChanges();
    httpMock.expectOne(r => r.url === '/api/admin/cycles').flush('boom', { status: 500, statusText: 'Server Error' });
    httpMock.expectOne(r => r.url === '/api/admin/loan-repayments').flush([row]);
    failed.detectChanges();
    const el = failed.nativeElement as HTMLElement;
    const banner = () => el.querySelector('.inline-banner--danger');
    expect(banner()?.textContent).toContain('admin.invoicePayments.cyclesError');
    expect(el.textContent).toContain('RCP-000001');

    // Reloading the payments doesn't hide it: the cycle list is still missing.
    failed.componentInstance.apply();
    httpMock.expectOne(r => r.url === '/api/admin/loan-repayments').flush([row]);
    failed.detectChanges();
    expect(banner()?.textContent).toContain('admin.invoicePayments.cyclesError');

    el.querySelector<HTMLButtonElement>('.inline-banner__dismiss')!.click();
    failed.detectChanges();
    expect(banner()).toBeNull();
  });
});
