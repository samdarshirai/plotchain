import { Component, ElementRef, EventEmitter, Input, NgZone, OnChanges, OnDestroy, Output, SimpleChanges, ViewChild, ViewEncapsulation, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { formatArea, formatInr } from '../shared/utils/plot-grid.util';
import { Booking, BookingStatus, EmiInstallment } from './models/associate-booking-page.model';
import { Sale } from '../admin/models/sale.model';
import { paymentsOf } from './booking-view.util';
import { PlotCompareComponent } from './plot-compare.component';
import { TableToolsComponent } from '../shared/components/table-tools/table-tools.component';

export const MAX_COMPARE = 4;

// One row shape for every Associate /plot-bookings table (team, left, right, mine).
export interface BookingRow {
  key: string;
  bookedAt: string;
  associateCode?: string | null;
  associateName?: string | null;
  associatePhone?: string | null;
  sponsorCode?: string | null;
  sponsorName?: string | null;
  projectName?: string | null;
  plotType?: string | null;
  plotNo?: string | null;
  roadSizeFt?: number | null;
  rate?: number | null;
  areaSqft?: number | null;
  price?: number | null;
  extraPrice?: number | null;
  total: number;
  paid: number;
  rest: number;
  installments?: EmiInstallment[];
  status?: BookingStatus;
  refundAmount?: number | null;
  cancellationCharge?: number | null;
}

export const bookingRow = (b: Booking): BookingRow => ({
  key: b.id, bookedAt: b.bookedAt, associateCode: b.associateCode, associateName: b.associateName, associatePhone: b.associatePhone,
  sponsorCode: b.sponsorCode, sponsorName: b.sponsorName,
  projectName: b.projectName, plotType: b.plotType, plotNo: b.plotNo, roadSizeFt: b.roadSizeFt, rate: b.rate, areaSqft: b.areaSqft,
  price: b.listPrice, extraPrice: b.extraPrice, total: b.totalAmount, paid: b.paidAmount, rest: b.dueAmount,
  installments: b.installments, status: b.status, refundAmount: b.refundAmount, cancellationCharge: b.cancellationCharge
});

// A recorded sale is a completed purchase: fully paid, nothing left.
export const saleRow = (s: Sale): BookingRow => ({
  key: s.id, bookedAt: s.recordedAt, associateCode: s.associateUserId, associateName: s.associateName,
  projectName: s.projectName, plotType: s.plotType, plotNo: s.plotNo, rate: s.rate, areaSqft: s.areaSqft,
  price: s.listPrice, extraPrice: s.extraPrice, total: s.amount, paid: s.amount, rest: 0
});

@Component({
  selector: 'app-booking-table',
  standalone: true,
  imports: [TableToolsComponent, CommonModule, TranslateModule, PlotCompareComponent],
  encapsulation: ViewEncapsulation.None,
  styleUrl: './booking-table.component.scss',
  template: `
    <div class="booking-table__filters">
      <label class="booking-table__filter">
        <span>{{ 'plotBookings.filter.plotId' | translate }}</span>
        <input type="search" [value]="plotFilter" (input)="plotFilter = $any($event.target).value" [placeholder]="'plotBookings.filter.plotIdPlaceholder' | translate" autocomplete="off">
      </label>
      <label class="booking-table__filter" *ngIf="filterAssociate">
        <span>{{ 'plotBookings.filter.associateId' | translate }}</span>
        <input type="search" [value]="associateFilter" (input)="associateFilter = $any($event.target).value" [placeholder]="'plotBookings.filter.associateIdPlaceholder' | translate" autocomplete="off">
      </label>
    </div>
    <app-plot-compare *ngIf="comparedRows.length >= 2" [rows]="comparedRows" [available]="availableRows" [atMax]="atMax" (add)="toggleCompare($event)" (remove)="removeCompared($event)" (clear)="clearCompared()"></app-plot-compare>
    <div class="booking-table__scroll">
      <app-table-tools filename="plot-bookings"></app-table-tools>
      <table class="booking-table" [attr.aria-label]="label">
        <thead>
          <tr>
            <th scope="col" class="table__sno">{{ 'common.serialNo' | translate }}</th>
            <th scope="col" class="booking-table__tick" *ngIf="compare"><span class="material-symbols-outlined th-icon" aria-hidden="true">check_box</span><span class="booking-table__sr">{{ 'plotBookings.table.compare' | translate }}</span></th>
            <th scope="col"><span class="material-symbols-outlined th-icon" aria-hidden="true">calendar_today</span>{{ 'plotBookings.table.bookingDate' | translate }}</th>
            <th scope="col"><span class="material-symbols-outlined th-icon" aria-hidden="true">badge</span>{{ 'plotBookings.table.associateId' | translate }}</th>
            <th scope="col"><span class="material-symbols-outlined th-icon" aria-hidden="true">person</span>{{ 'plotBookings.table.name' | translate }}</th>
            <th scope="col"><span class="material-symbols-outlined th-icon" aria-hidden="true">call</span>{{ 'plotBookings.table.mobile' | translate }}</th>
            <ng-container *ngIf="sponsor">
              <th scope="col"><span class="material-symbols-outlined th-icon" aria-hidden="true">badge</span>{{ 'plotBookings.table.sponsorId' | translate }}</th>
              <th scope="col"><span class="material-symbols-outlined th-icon" aria-hidden="true">person</span>{{ 'plotBookings.table.sponsorName' | translate }}</th>
            </ng-container>
            <th scope="col"><span class="material-symbols-outlined th-icon" aria-hidden="true">apartment</span>{{ 'plotBookings.table.project' | translate }}</th>
            <th scope="col"><span class="material-symbols-outlined th-icon" aria-hidden="true">category</span>{{ 'plotBookings.table.plotType' | translate }}</th>
            <th scope="col"><span class="material-symbols-outlined th-icon" aria-hidden="true">tag</span>{{ 'plotBookings.table.plotNo' | translate }}</th>
            <th scope="col" class="booking-table__num"><span class="material-symbols-outlined th-icon" aria-hidden="true">square_foot</span>{{ 'plotBookings.table.roadSize' | translate }}</th>
            <th scope="col" class="booking-table__num"><span class="material-symbols-outlined th-icon" aria-hidden="true">sell</span>{{ 'plotBookings.table.rate' | translate }}</th>
            <th scope="col" class="booking-table__num"><span class="material-symbols-outlined th-icon" aria-hidden="true">square_foot</span>{{ 'plotBookings.table.area' | translate }}</th>
            <th scope="col" class="booking-table__num"><span class="material-symbols-outlined th-icon" aria-hidden="true">payments</span>{{ 'plotBookings.table.price' | translate }}</th>
            <th scope="col" class="booking-table__num"><span class="material-symbols-outlined th-icon" aria-hidden="true">payments</span>{{ 'plotBookings.table.extraPrice' | translate }}</th>
            <th scope="col" class="booking-table__num"><span class="material-symbols-outlined th-icon" aria-hidden="true">payments</span>{{ 'plotBookings.table.totalPrice' | translate }}</th>
            <th scope="col" class="booking-table__num"><span class="material-symbols-outlined th-icon" aria-hidden="true">payments</span>{{ 'plotBookings.table.paid' | translate }}</th>
            <th scope="col" class="booking-table__num"><span class="material-symbols-outlined th-icon" aria-hidden="true">account_balance_wallet</span>{{ 'plotBookings.table.rest' | translate }}</th>
            <th scope="col"><span class="material-symbols-outlined th-icon" aria-hidden="true">info</span>{{ 'plotBookings.table.details' | translate }}</th>
          </tr>
        </thead>
        <tbody>
          <tr class="booking-table__empty" *ngIf="!visibleRows.length">
            <td [attr.colspan]="colCount">{{ 'plotBookings.table.empty' | translate }}</td>
          </tr>
          <ng-container *ngFor="let r of visibleRows; let idx = index; trackBy: trackKey">
            <tr [class.booking-table__row--selected]="r.key === selectedKey" [attr.data-booking-id]="r.key">
              <td class="table__sno" [attr.data-label]="'common.serialNo' | translate">{{ idx + 1 }}</td>
              <td class="booking-table__tick" *ngIf="compare" [attr.data-label]="'plotBookings.table.compare' | translate">
                <input type="checkbox" *ngIf="r.installments" [checked]="compared.has(r.key)" [disabled]="!compared.has(r.key) && atMax" (change)="toggleCompare(r.key)"
                  [attr.aria-label]="'plotBookings.compare.select' | translate: { plot: r.plotNo || '' }">
              </td>
              <td class="booking-table__mono" [attr.data-label]="'plotBookings.table.bookingDate' | translate">{{ r.bookedAt | date: 'd MMM y, h:mm:ss a' : '+0530' }}</td>
              <td class="booking-table__mono editable-table__cell--bold" [attr.data-label]="'plotBookings.table.associateId' | translate">{{ r.associateCode || '—' }}</td>
              <td class="editable-table__cell--bold" [attr.data-label]="'plotBookings.table.name' | translate">{{ r.associateName || '—' }}</td>
              <td class="booking-table__mono" [attr.data-label]="'plotBookings.table.mobile' | translate">{{ r.associatePhone || '—' }}</td>
              <ng-container *ngIf="sponsor">
                <td class="booking-table__mono editable-table__cell--bold" [attr.data-label]="'plotBookings.table.sponsorId' | translate">{{ r.sponsorCode || '—' }}</td>
                <td [attr.data-label]="'plotBookings.table.sponsorName' | translate">{{ r.sponsorName || '—' }}</td>
              </ng-container>
              <td class="booking-table__wrap" [attr.data-label]="'plotBookings.table.project' | translate">{{ r.projectName || '—' }}</td>
              <td [attr.data-label]="'plotBookings.table.plotType' | translate">{{ r.plotType ? ('plotTile.type.' + r.plotType | translate) : '—' }}</td>
              <td class="booking-table__mono" [attr.data-label]="'plotBookings.table.plotNo' | translate">{{ r.plotNo || '—' }}</td>
              <td class="booking-table__num" [attr.data-label]="'plotBookings.table.roadSize' | translate">{{ r.roadSizeFt != null ? r.roadSizeFt + ' ft' : '—' }}</td>
              <td class="booking-table__num" [attr.data-label]="'plotBookings.table.rate' | translate">{{ money(r.rate) }}</td>
              <td class="booking-table__num" [attr.data-label]="'plotBookings.table.area' | translate">{{ r.areaSqft == null ? '—' : area(r.areaSqft) }}</td>
              <td class="booking-table__num" [attr.data-label]="'plotBookings.table.price' | translate">{{ money(r.price) }}</td>
              <td class="booking-table__num" [attr.data-label]="'plotBookings.table.extraPrice' | translate">{{ money(r.extraPrice ?? 0) }}</td>
              <td class="booking-table__num" [attr.data-label]="'plotBookings.table.totalPrice' | translate">{{ money(r.total) }}</td>
              <td class="booking-table__num" [attr.data-label]="'plotBookings.table.paid' | translate">{{ money(r.paid) }}</td>
              <td class="booking-table__num" [attr.data-label]="'plotBookings.table.rest' | translate">{{ money(r.rest) }}</td>
              <td [attr.data-label]="'plotBookings.table.details' | translate">
                <button type="button" class="booking-table__details" *ngIf="r.installments"
                  aria-haspopup="dialog" (click)="toggle(r)">
                  {{ 'plotBookings.table.detailsAction' | translate }}
                </button>
              </td>
            </tr>
          </ng-container>
        </tbody>
        <tfoot *ngIf="visibleRows.length">
          <tr class="editable-table__total">
            <td class="table__sno"></td>
            <td *ngIf="compare"></td>
            <td>{{ 'common.total' | translate }}</td>
            <td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td>
            <ng-container *ngIf="sponsor"><td></td><td></td></ng-container>
            <td class="booking-table__num" [attr.data-label]="'plotBookings.table.area' | translate">{{ area(sum('areaSqft')) }}</td>
            <td class="booking-table__num" [attr.data-label]="'plotBookings.table.price' | translate">{{ money(sum('price')) }}</td>
            <td class="booking-table__num" [attr.data-label]="'plotBookings.table.extraPrice' | translate">{{ money(sum('extraPrice')) }}</td>
            <td class="booking-table__num" [attr.data-label]="'plotBookings.table.totalPrice' | translate">{{ money(sum('total')) }}</td>
            <td class="booking-table__num" [attr.data-label]="'plotBookings.table.paid' | translate">{{ money(sum('paid')) }}</td>
            <td class="booking-table__num" [attr.data-label]="'plotBookings.table.rest' | translate">{{ money(sum('rest')) }}</td>
            <td></td>
          </tr>
        </tfoot>
      </table>
    </div>
    <div class="booking-compare-bar" *ngIf="compare && comparedRows.length >= 2 && !panelVisible" role="region" [attr.aria-label]="'plotBookings.compare.title' | translate: { count: comparedRows.length }">
      <span>{{ 'plotBookings.compare.title' | translate: { count: comparedRows.length } }}</span>
      <button type="button" class="booking-compare-bar__view" (click)="viewComparison()">{{ 'plotBookings.compare.view' | translate }}</button>
      <button type="button" class="booking-compare-bar__clear" (click)="clearCompared()">{{ 'plotBookings.compare.clear' | translate }}</button>
    </div>
    <div class="booking-modal" *ngIf="inline && popupRow as r" (keydown.escape)="expandedKey = null"
         (click)="$event.target === $event.currentTarget && (expandedKey = null)">
      <div class="booking-modal__box" role="dialog" aria-modal="true" aria-labelledby="booking-modal-title">
        <h2 class="booking-modal__title" id="booking-modal-title">{{ r.projectName || '—' }} · {{ r.plotNo || '—' }}</h2>
        <div class="booking-modal__scroll">
          <table class="booking-table__installments">
            <thead><tr>
              <th scope="col" class="table__sno">{{ 'common.serialNo' | translate }}</th>
              <th scope="col"><span class="material-symbols-outlined th-icon" aria-hidden="true">calendar_today</span>{{ 'plotBookings.payments.paymentDate' | translate }}</th>
              <th scope="col"><span class="material-symbols-outlined th-icon" aria-hidden="true">payments</span>{{ 'plotBookings.payments.amount' | translate }}</th>
              <th scope="col"><span class="material-symbols-outlined th-icon" aria-hidden="true">receipt_long</span>{{ 'plotBookings.payments.receiptNo' | translate }}</th>
              <th scope="col"><span class="material-symbols-outlined th-icon" aria-hidden="true">credit_card</span>{{ 'plotBookings.payments.mode' | translate }}</th>
              <th scope="col"><span class="material-symbols-outlined th-icon" aria-hidden="true">tag</span>{{ 'plotBookings.payments.instrumentNo' | translate }}</th>
              <th scope="col"><span class="material-symbols-outlined th-icon" aria-hidden="true">calendar_today</span>{{ 'plotBookings.payments.date' | translate }}</th>
            </tr></thead>
            <tbody>
              <tr *ngIf="!payments(r).length"><td colspan="7">{{ 'plotBookings.payments.empty' | translate }}</td></tr>
              <tr *ngFor="let i of payments(r); let n = index">
                <td class="table__sno" [attr.data-label]="'common.serialNo' | translate">{{ n + 1 }}</td>
                <td class="booking-table__mono" [attr.data-label]="'plotBookings.payments.paymentDate' | translate">{{ i.confirmedAt ? (i.confirmedAt | date: 'd MMM y, h:mm:ss a' : '+0530') : '—' }}</td>
                <td class="booking-table__mono" [attr.data-label]="'plotBookings.payments.amount' | translate">{{ money(i.amount) }}</td>
                <td class="booking-table__mono" [attr.data-label]="'plotBookings.payments.receiptNo' | translate">{{ i.receiptNo || '—' }}</td>
                <td [attr.data-label]="'plotBookings.payments.mode' | translate">{{ i.paymentMode ? ('admin.projectsPlots.paymentMode.' + i.paymentMode | translate) : '—' }}</td>
                <td class="booking-table__mono" [attr.data-label]="'plotBookings.payments.instrumentNo' | translate">{{ i.paymentRef || '—' }}</td>
                <td class="booking-table__mono" [attr.data-label]="'plotBookings.payments.date' | translate">{{ i.paidAt ? (i.paidAt | date: 'mediumDate') : '—' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="booking-modal__footer">
          <button type="button" class="booking-modal__close" (click)="expandedKey = null">{{ 'plotBookings.table.close' | translate }}</button>
        </div>
      </div>
    </div>
  `
})
export class BookingTableComponent implements OnChanges, OnDestroy {
  @Input({ required: true }) rows: BookingRow[] = [];
  @Input() label = '';
  // inline: Details opens the installment schedule in a popup; otherwise it just emits.
  @Input() inline = false;
  // Associate Id filter only where rows belong to different associates (team, sales).
  @Input() filterAssociate = false;
  // Sponsor Id / Name columns (My Sales).
  @Input() sponsor = false;
  plotFilter = '';
  associateFilter = '';
  @Input() selectedKey: string | null = null;
  @Output() details = new EventEmitter<string>();

  expandedKey: string | null = null;

  // Compare mode (Team / Left / Right): compared plots are kept as row snapshots, so a comparison survives filter and
  // date changes. A snapshot is refreshed when its booking is in `rows` again. At most MAX_COMPARE.
  @Input() compare = false;
  compared = new Map<string, BookingRow>();

  ngOnChanges(c: SimpleChanges): void {
    if (c['rows'] && this.compared.size) {
      this.rows.forEach(r => { if (this.compared.has(r.key)) { this.compared.set(r.key, r); } });
    }
  }

  // Sticky bar: shown when the compare panel is scrolled out of view. Without IntersectionObserver it is never shown.
  panelVisible = true;
  private panelEl: HTMLElement | null = null;
  private observer: IntersectionObserver | null = null;
  private zone = inject(NgZone);

  @ViewChild(PlotCompareComponent, { read: ElementRef }) set panel(el: ElementRef<HTMLElement> | undefined) {
    this.observer?.disconnect();
    this.observer = null;
    this.panelEl = el?.nativeElement ?? null;
    if (this.panelEl && typeof IntersectionObserver !== 'undefined') {
      this.observer = new IntersectionObserver(([e]) => this.zone.run(() => this.setPanelVisible(e.isIntersecting)));
      this.observer.observe(this.panelEl);
    }
  }

  setPanelVisible(v: boolean): void { this.panelVisible = v; }
  viewComparison(): void { this.panelEl?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  ngOnDestroy(): void { this.observer?.disconnect(); }

  get colCount(): number { return 17 + (this.compare ? 1 : 0) + (this.sponsor ? 2 : 0); }
  get atMax(): boolean { return this.compared.size >= MAX_COMPARE; }
  get availableRows(): BookingRow[] { return this.atMax ? [] : this.rows.filter(r => r.installments && !this.compared.has(r.key)); }
  get comparedRows(): BookingRow[] { return Array.from(this.compared.values()); }
  toggleCompare(key: string): void {
    if (this.compared.delete(key)) { return; }
    const row = this.rows.find(r => r.key === key);
    if (row && !this.atMax) { this.compared.set(key, row); }
  }
  removeCompared(key: string): void { this.compared.delete(key); }
  clearCompared(): void { this.compared.clear(); }

  money = (n: number | null | undefined): string => (n == null ? '—' : formatInr(n));
  area = formatArea;

  get visibleRows(): BookingRow[] {
    const plot = this.plotFilter.trim().toLowerCase();
    const assoc = this.filterAssociate ? this.associateFilter.trim().toLowerCase() : '';
    if (!plot && !assoc) { return this.rows; }
    return this.rows.filter(r => (r.plotNo ?? '').toLowerCase().includes(plot) && (r.associateCode ?? '').toLowerCase().includes(assoc));
  }

  sum(field: 'areaSqft' | 'price' | 'extraPrice' | 'total' | 'paid' | 'rest'): number {
    return this.visibleRows.reduce((acc, r) => acc + (r[field] ?? 0), 0);
  }

  trackKey = (_: number, r: BookingRow): string => r.key;

  get popupRow(): BookingRow | undefined {
    return this.rows.find(r => r.key === this.expandedKey && r.installments);
  }

  payments = (r: BookingRow): EmiInstallment[] => paymentsOf(r.installments);

  toggle(r: BookingRow): void {
    this.expandedKey = r.key;
    this.details.emit(r.key);
  }
}
