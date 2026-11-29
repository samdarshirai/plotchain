import { formatIst } from '../shared/utils/ist-date';
import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { CommonModule, CurrencyPipe, DatePipe } from '@angular/common';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Subject } from 'rxjs';
import { reduce, expand, takeUntil } from 'rxjs/operators';
import { EMPTY } from 'rxjs';
import { AssociateProfileService } from '../profile-kyc/associate-profile.service';
import { AssociateProfileResponse } from '../profile-kyc/models/associate-profile.model';
import { IncomeStatementService } from './income-statement.service';
import { RewardTierRow } from './models/reward-tier-row.model';
import { AssociateLedgerEntry } from './models/associate-ledger-entry.model';
import { AssociateLedgerPage, AssociateLedgerFilters } from './models/associate-ledger-page.model';
import { IncomeSummaryRow } from './models/income-summary-row.model';
import { TabBarComponent, TabDefinition } from '../shared/components/tab-bar/tab-bar.component';
import { BadgeTone, EditableTableColumn, EditableTableComponent } from '../shared/components/editable-table/editable-table.component';
import { DateRangeComponent } from '../shared/components/date-range/date-range.component';
import { InlineBannerComponent } from '../shared/components/inline-banner/inline-banner.component';
import { TableToolsComponent } from '../shared/components/table-tools/table-tools.component';

const PAGE_SIZE = 100; // backend max; all pages are fetched so the Total row covers every entry
const CYCLE_LOOKUP_SIZE = 100;

const TAB_ROUTES = [
  { id: 'ALL', labelKey: 'incomeStatement.tabAll', path: '/income-statement' },
  { id: 'DIRECT', labelKey: 'incomeStatement.tabDirect', path: '/income-statement/direct' },
  { id: 'MATCHING', labelKey: 'incomeStatement.tabMatching', path: '/income-statement/matching' },
  { id: 'SPONSOR_MATCHING', labelKey: 'incomeStatement.tabSponsorMatching', path: '/income-statement/sponsor-matching' },
  { id: 'ROYALTY', labelKey: 'incomeStatement.tabRoyalty', path: '/income-statement/royalty' },
  { id: 'REWARD', labelKey: 'incomeStatement.tabReward', path: '/income-statement/reward' },
  { id: 'DOWNLINE', labelKey: 'incomeStatement.tabDownline', path: '/income-statement/downline' }
];

const IDENTITY_KEYS = ['associateId', 'name', 'memberId'];
// No Rewards column: rewards are paid separately and show only on the Reward tab (CLAUDE.md).
const DOWNLINE_KEYS = ['paymentDate', 'associateId', 'name', 'direct', 'matching', 'royalty', 'sponsor', 'totalIncome',
  'tds', 'processing', 'payable', 'paidStatus'];
const DOWNLINE_MONEY = ['direct', 'matching', 'royalty', 'sponsor', 'totalIncome', 'tds', 'processing', 'payable'] as const;

const MATCHING_KEYS = ['bflb', 'bfrb', 'nlb', 'nrb', 'tlb', 'trb', 'clb', 'crb'];

export interface CycleOption {
  cycleId: string;
  cyclePeriodStart: string;
  cyclePeriodEnd: string | null;
}

// One date style across every income-statement tab (Reward Statement design): "12 Aug 2026",
// date-times "12 Aug 2026, 14:32", ranges "01 Aug 2026 – 15 Aug 2026".
const DATE_FORMAT = 'dd MMM yyyy';

@Component({
  selector: 'app-income-statement',
  standalone: true,
  imports: [TableToolsComponent, CommonModule, TranslateModule, TabBarComponent, EditableTableComponent, InlineBannerComponent, DateRangeComponent],
  providers: [DatePipe, CurrencyPipe],
  template: `
    <div class="income-statement" [attr.data-income-type]="activeIncomeType" [class.income-statement--matching]="activeIncomeType === 'MATCHING'" [class.income-statement--reward]="activeIncomeType === 'REWARD'" [class.income-statement--direct]="activeIncomeType === 'DIRECT'" [class.income-statement--all]="activeIncomeType === 'ALL'">
      <div class="income-statement__head">
        <div class="income-statement__intro">
          <h1 class="income-statement__title">{{ (activeIncomeType === 'DOWNLINE' ? 'incomeStatement.tabDownline' : 'incomeStatement.title') | translate }}</h1>
          <p class="income-statement__subtitle">{{ 'incomeStatement.subtitle' | translate }}</p>
        </div>

        <div class="income-statement__tabs" *ngIf="activeIncomeType !== 'DOWNLINE'">
          <app-tab-bar [tabs]="tabs" [activeTabId]="activeIncomeType" (tabChange)="onTabChange($event)"></app-tab-bar>
        </div>
      </div>

      <dl class="income-statement__legend" *ngIf="activeIncomeType === 'MATCHING'">
        <div *ngFor="let key of legendKeys"><dt>{{ 'incomeStatement.' + key + 'Abbr' | translate }}</dt><dd>{{ 'incomeStatement.' + key + 'Legend' | translate }}</dd></div>
      </dl>

      <div class="income-statement__cards income-statement__cards--summary" *ngIf="activeIncomeType !== 'REWARD' && page">
        <div class="income-statement__card">
          <span class="income-statement__card-label">{{ 'incomeStatement.totalIncome' | translate }}</span>
          <span class="income-statement__card-value">{{ formatCurrency(page.totalGrossAmount) }}</span>
        </div>
        <div class="income-statement__card">
          <span class="income-statement__card-label">{{ 'incomeStatement.entriesCount' | translate }}</span>
          <span class="income-statement__card-value">{{ page.totalElements }}</span>
        </div>
      </div>

      <div class="income-statement__filters" *ngIf="activeIncomeType === 'DOWNLINE'">
        <div class="income-statement__filter-field">
          <label>
            {{ 'incomeStatement.cycleFilterLabel' | translate }}
            <select (change)="onDownlineCycleChange($any($event.target).value)">
              <option value="">{{ 'incomeStatement.cycleFilterAllOption' | translate }}</option>
              <option *ngFor="let cycle of downlineCycles" [value]="cycle.cycleId" [selected]="cycle.cycleId === downlineCycleId">
                {{ formatDate(cycle.cyclePeriodStart) }} – {{ formatEndDate(cycle.cyclePeriodEnd) }}
              </option>
            </select>
          </label>
        </div>
        <app-date-range [from]="dateFrom" [to]="dateTo" (rangeChange)="onDateRangeChange($event)"></app-date-range>
      </div>

      <div class="income-statement__filters" *ngIf="activeIncomeType === 'ALL'">
        <div class="income-statement__filter-field">
          <label>
            {{ 'incomeStatement.cycleFilterLabel' | translate }}
            <select (change)="onSummaryCycleChange($any($event.target).value)">
              <option value="">{{ 'incomeStatement.cycleFilterAllOption' | translate }}</option>
              <option *ngFor="let cycle of summaryCycles" [value]="cycle.cycleId" [selected]="cycle.cycleId === summaryCycleId">
                {{ formatDate(cycle.cyclePeriodStart) }} – {{ formatEndDate(cycle.cyclePeriodEnd) }}
              </option>
            </select>
          </label>
        </div>
        <app-date-range [from]="dateFrom" [to]="dateTo" (rangeChange)="onDateRangeChange($event)"></app-date-range>
      </div>

      <div class="income-statement__filters" *ngIf="activeIncomeType !== 'REWARD' && activeIncomeType !== 'ALL' && activeIncomeType !== 'DOWNLINE'">
        <div class="income-statement__filter-field">
          <label>
            {{ 'incomeStatement.cycleFilterLabel' | translate }}
            <select (change)="onCycleIdChange($any($event.target).value)">
              <option value="">{{ 'incomeStatement.cycleFilterAllOption' | translate }}</option>
              <option *ngFor="let cycle of cycles" [value]="cycle.cycleId">
                {{ formatDate(cycle.cyclePeriodStart) }} – {{ formatEndDate(cycle.cyclePeriodEnd) }}
              </option>
            </select>
          </label>
        </div>
        <div class="income-statement__filter-field">
          <label>
            {{ 'incomeStatement.statusFilterLabel' | translate }}
            <select (change)="onStatusChange($any($event.target).value)">
              <option value="">{{ 'incomeStatement.statusFilterAllOption' | translate }}</option>
              <option value="PENDING">{{ 'incomeStatement.statusPendingOption' | translate }}</option>
              <option value="CARRIED_FORWARD">{{ 'incomeStatement.statusCarriedForwardOption' | translate }}</option>
              <option value="PAID">{{ 'incomeStatement.statusPaidOption' | translate }}</option>
              <option value="REVERSED">{{ 'incomeStatement.statusReversedOption' | translate }}</option>
            </select>
          </label>
        </div>
        <app-date-range [from]="dateFrom" [to]="dateTo" (rangeChange)="onDateRangeChange($event)"></app-date-range>
      </div>

      <app-inline-banner *ngIf="loadError" tone="danger" class="income-statement__load-error">
        {{ 'incomeStatement.loadError' | translate }}
      </app-inline-banner>

      <div class="income-statement__table" [class.income-statement__table--downline]="activeIncomeType === 'DOWNLINE'" *ngIf="activeIncomeType !== 'REWARD'">
        <app-table-tools filename="income-statement"></app-table-tools>
        <app-editable-table
          [readOnly]="true"
          [columns]="statementColumns"
          [rows]="statementRows"
          [emptyStateLabel]="'incomeStatement.emptyState' | translate"
        ></app-editable-table>
      </div>

      <ng-container *ngIf="activeIncomeType === 'REWARD'">
        <section class="income-statement__band">
          <div class="income-statement__band-cell">
            <span class="income-statement__reward-eyebrow">{{ 'incomeStatement.currentRank' | translate }}</span>
            <span class="income-statement__reward-rank">{{ currentRank }}</span>
          </div>
          <div class="income-statement__band-cell" *ngIf="nextTier as n; else allDone">
            <div class="income-statement__band-next">
              <span class="income-statement__reward-eyebrow">{{ 'incomeStatement.nextReward' | translate }}</span>
              <strong class="income-statement__band-next-name">{{ n.designation }}<span class="income-statement__band-next-prize"> {{ n.reward }}</span></strong>
            </div>
            <div class="income-statement__leg" *ngFor="let leg of n.legs">
              <span class="income-statement__leg-name">{{ leg.labelKey | translate }}</span>
              <span class="income-statement__leg-bar" role="progressbar" [attr.aria-valuenow]="leg.pct" aria-valuemin="0" aria-valuemax="100">
                <span class="income-statement__leg-fill" [style.width.%]="leg.pct"></span>
              </span>
              <span class="income-statement__leg-togo">{{ leg.toGo }} {{ 'incomeStatement.toGo' | translate }}</span>
            </div>
          </div>
          <ng-template #allDone>
            <div class="income-statement__band-cell">
              <strong class="income-statement__band-next-name">{{ 'incomeStatement.allRewardsDone' | translate }}</strong>
            </div>
          </ng-template>
          <div class="income-statement__band-cell income-statement__business" *ngIf="rewardCards.length === 6">
            <span></span>
            <span class="income-statement__business-head">{{ 'incomeStatement.colLeftLeg' | translate }}</span>
            <span class="income-statement__business-head">{{ 'incomeStatement.colRightLeg' | translate }}</span>
            <ng-container *ngFor="let row of businessRows; let i = index">
              <span class="income-statement__business-row">{{ row | translate }}</span>
              <span class="income-statement__business-value">{{ rewardCards[i * 2].value }}</span>
              <span class="income-statement__business-value">{{ rewardCards[i * 2 + 1].value }}</span>
            </ng-container>
          </div>
        </section>

        <app-tab-bar [tabs]="rewardTabs" [activeTabId]="rewardView" (tabChange)="rewardView = $any($event)"></app-tab-bar>

        <div class="income-statement__table" *ngIf="rewardView === 'tiers'">
          <app-table-tools filename="income-statement"></app-table-tools>
          <app-editable-table [readOnly]="true" [serial]="false" [columns]="rewardTierColumns" [rows]="rewardTierRows"></app-editable-table>
        </div>

        <ng-container *ngIf="rewardView === 'achieved'">
          <app-date-range [from]="dateFrom" [to]="dateTo" (rangeChange)="onDateRangeChange($event)"></app-date-range>
          <div class="income-statement__table">
            <app-table-tools filename="income-statement"></app-table-tools>
            <app-editable-table
              [readOnly]="true"
              [columns]="achievedColumns"
              [rows]="achievedRows"
              [emptyStateLabel]="'incomeStatement.achievedEmptyState' | translate"
            ></app-editable-table>
          </div>
        </ng-container>
      </ng-container>

    </div>
  `
})
export class IncomeStatementComponent implements OnInit, OnDestroy {
  private incomeStatementService = inject(IncomeStatementService);
  private profileService = inject(AssociateProfileService);
  private profile: AssociateProfileResponse | null = null;
  private translate = inject(TranslateService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private currencyPipe = inject(CurrencyPipe);
  protected datePipe = inject(DatePipe);
  private destroyed$ = new Subject<void>();

  legendKeys = ['bflb', 'nlb', 'tlb', 'clb', 'bfrb', 'nrb', 'trb', 'crb'];

  page: AssociateLedgerPage | null = null;
  loadError = false;
  cycles: CycleOption[] = [];
  activeIncomeType = 'ALL';
  statementColumns: EditableTableColumn[] = [];
  statementRows: Record<string, string>[] = [];
  currentRank = '—';
  rewardCards: { labelKey: string; value: string }[] = [];
  readonly businessRows = ['incomeStatement.rowTotal', 'incomeStatement.rowPaid', 'incomeStatement.rowNew'];
  nextTier: { designation: string; reward: string; legs: { labelKey: string; pct: number; toGo: string }[] } | null = null;
  rewardTierColumns: EditableTableColumn[] = [];
  rewardView: 'tiers' | 'achieved' = 'tiers';
  rewardTierRows: Record<string, string>[] = [];
  achievedColumns: EditableTableColumn[] = [];
  achievedRows: Record<string, string>[] = [];
  private cycleId = '';
  dateFrom = '';
  dateTo = '';
  private status = '';
  downlineCycles: CycleOption[] = [];
  downlineCycleId = '';
  private downlineAll: IncomeSummaryRow[] = [];
  summaryCycles: CycleOption[] = [];
  summaryCycleId = '';
  private summaryAll: IncomeSummaryRow[] = [];

  get rewardTabs(): TabDefinition[] {
    return [
      { id: 'tiers', label: this.translate.instant('incomeStatement.tiersTitle') },
      { id: 'achieved', label: this.translate.instant('incomeStatement.achievedRewardsTitle') }
    ];
  }

  get tabs(): TabDefinition[] {
    return TAB_ROUTES.filter(t => t.id !== 'DOWNLINE').map(t => ({ id: t.id, label: this.translate.instant(t.labelKey) }));
  }

  ngOnInit(): void {
    // buildColumns() uses translate.get() (reactive) rather than instant() -- instant() only
    // resolves once the async translation file fetch (TranslateHttpLoader) completes, so a
    // synchronous instant() call here would bake in the raw i18n key. onLangChange keeps the
    // columns in sync if the user switches languages after initial load.
    this.buildColumns();
    this.translate.onLangChange.pipe(takeUntil(this.destroyed$)).subscribe(() => this.buildColumns());
    this.loadCycleOptions();
    this.profileService.getProfile().pipe(takeUntil(this.destroyed$)).subscribe({
      next: p => {
        this.profile = p;
        this.updateTableRows();
      },
      error: () => {}
    });
    // Angular reuses this instance across the sibling /income-statement/* routes (see
    // app.routes.ts), so data must be subscribed to, not read once. Fires on init too.
    this.route.data.pipe(takeUntil(this.destroyed$)).subscribe(data => {
      this.activeIncomeType = (data['incomeType'] as string) ?? 'ALL';
      this.buildColumns();
      this.loadPage();
    });
  }

  ngOnDestroy(): void {
    this.destroyed$.next();
    this.destroyed$.complete();
  }

  private buildColumns(): void {
    if (this.activeIncomeType === 'MATCHING') {
      this.buildMatchingColumns();
      return;
    }
    if (this.activeIncomeType === 'REWARD') {
      this.buildRewardColumns();
      return;
    }
    if (this.activeIncomeType === 'DIRECT') {
      this.buildDirectColumns();
      return;
    }
    if (this.activeIncomeType === 'ROYALTY') {
      this.buildRoyaltyColumns();
      return;
    }
    if (this.activeIncomeType === 'SPONSOR_MATCHING') {
      this.buildSponsorMatchingColumns();
      return;
    }
    if (this.activeIncomeType === 'DOWNLINE') {
      this.buildDownlineColumns();
      return;
    }
    this.buildSummaryColumns();
  }

  // ALL tab: one row per period, then a Total row. Total Income is gross across every income
  // type; Payable = Total Income - TDS - Processing Charge.
  private buildSummaryColumns(): void {
    const keys = ['Period', 'DirectIncome', 'MatchingIncome', 'SponsorIncome', 'RoyaltyBonus', 'TotalIncome',
      'Tds', 'ProcessingCharge', 'PayableAmount', 'PaidStatus', 'PaymentDate'];
    const rowKeys = ['period', 'direct', 'matching', 'sponsor', 'royalty', 'totalIncome',
      'tds', 'processing', 'payable', 'paidStatus', 'paymentDate'];
    this.translate
      .get(keys.map(k => 'incomeStatement.column' + k))
      .pipe(takeUntil(this.destroyed$))
      .subscribe(t => {
        const paid = this.translate.instant('incomeStatement.payStatusPaid');
        const unpaid = this.translate.instant('incomeStatement.payStatusUnpaid');
        const tone = (v: string | number): BadgeTone => (v === paid ? 'success' : v === unpaid ? 'danger' : 'warning');
        this.statementColumns = rowKeys.map((key, i) => ({
          key, label: t['incomeStatement.column' + keys[i]], type: 'text' as const, bold: IDENTITY_KEYS.includes(key),
          ...(key === 'paidStatus' ? { type: 'badge' as const, badgeTone: tone } : {})
        }));
      });
  }

  onSummaryCycleChange(value: string): void {
    this.summaryCycleId = value;
    this.updateSummaryRows();
  }

  private updateSummaryRows(): void {
    const rows = this.summaryAll.filter(r => !this.summaryCycleId || r.cycleId === this.summaryCycleId);
    const money = ['direct', 'matching', 'sponsor', 'royalty', 'totalIncome', 'tds', 'processing', 'payable'] as const;
    const totals: Record<string, number> = Object.fromEntries(money.map(k => [k, 0]));
    const out: Record<string, string>[] = rows.map(r => {
      const values: Record<string, number> = {
        direct: r.gross.DIRECT ?? 0,
        matching: r.gross.MATCHING ?? 0,
        sponsor: r.gross.SPONSOR_MATCHING ?? 0,
        royalty: r.gross.ROYALTY ?? 0,
        totalIncome: r.totalGross,
        tds: r.tds,
        processing: r.adminCharges,
        payable: r.totalNet
      };
      money.forEach(k => (totals[k] += values[k]));
      const status = r.paidCount === 0 ? 'payStatusUnpaid' : r.paidCount >= r.entryCount ? 'payStatusPaid' : 'payStatusPartial';
      return {
        period: `${this.formatDate(r.cyclePeriodStart, DATE_FORMAT)} – ${this.formatEndDate(r.cyclePeriodEnd, DATE_FORMAT)}`,
        ...Object.fromEntries(money.map(k => [k, this.formatCurrency(values[k])])),
        paidStatus: this.translate.instant('incomeStatement.' + status),
        paymentDate: r.paidAt ? formatIst(r.paidAt) : '—'
      };
    });
    if (out.length) {
      out.push({
        period: this.translate.instant('incomeStatement.totalRow'),
        ...Object.fromEntries(money.map(k => [k, this.formatCurrency(totals[k])])),
        paidStatus: '',
        paymentDate: ''
      });
    }
    this.statementRows = out;
  }

  // My Downline Income Report: one row per downline associate x cycle covering
  // Direct, Matching, Royalty and Sponsor (Rewards excluded, paid separately), then a Total row.
  private buildDownlineColumns(): void {
    const keys = ['PaymentDate', 'AssociateId', 'AssociateName', 'DirectIncome', 'MatchingIncome', 'RoyaltyIncome', 'SponsorIncome', 'TotalIncome',
      'Tds', 'ProcessingFee', 'PayableAmount', 'PaidStatus'];
    this.translate
      .get(keys.map(k => 'incomeStatement.column' + k))
      .pipe(takeUntil(this.destroyed$))
      .subscribe(t => {
        const paid = this.translate.instant('incomeStatement.payStatusPaid');
        const unpaid = this.translate.instant('incomeStatement.payStatusUnpaid');
        const tone = (v: string | number): BadgeTone => (v === paid ? 'success' : v === unpaid ? 'danger' : v ? 'warning' : 'default');
        this.statementColumns = DOWNLINE_KEYS.map((key, i) => ({
          key, label: t['incomeStatement.column' + keys[i]], type: 'text' as const, bold: IDENTITY_KEYS.includes(key),
          ...(key === 'paidStatus' ? { type: 'badge' as const, badgeTone: tone } : {})
        }));
      });
  }

  onDownlineCycleChange(value: string): void {
    this.downlineCycleId = value;
    this.updateDownlineRows();
  }

  private updateDownlineRows(): void {
    const rows = this.downlineAll.filter(r => !this.downlineCycleId || r.cycleId === this.downlineCycleId);
    const sums: Record<string, number> = Object.fromEntries(DOWNLINE_MONEY.map(k => [k, 0]));
    const out = rows.map(r => {
      const values: Record<string, number> = {
        direct: r.gross.DIRECT ?? 0,
        matching: r.gross.MATCHING ?? 0,
        royalty: r.gross.ROYALTY ?? 0,
        sponsor: r.gross.SPONSOR_MATCHING ?? 0,
        totalIncome: r.totalGross,
        tds: r.tds,
        processing: r.adminCharges,
        payable: r.totalNet
      };
      DOWNLINE_MONEY.forEach(k => (sums[k] += values[k]));
      const status = r.paidCount === 0 ? 'payStatusUnpaid' : r.paidCount >= r.entryCount ? 'payStatusPaid' : 'payStatusPartial';
      return {
        paymentDate: r.paidAt ? formatIst(r.paidAt) : '—',
        associateId: r.associateUserId ?? '',
        name: r.associateName ?? '',
        ...Object.fromEntries(DOWNLINE_MONEY.map(k => [k, this.formatCurrency(values[k])])),
        paidStatus: this.translate.instant('incomeStatement.' + status)
      };
    });
    this.statementRows = this.withTotal(out, DOWNLINE_KEYS, sums);
  }

  private buildRewardColumns(): void {
    const keys = ['#', 'columnMatchingVolume', 'columnDesignation', 'columnReward', 'leftLeg', 'rightLeg', 'columnStatus'];
    const achievedKeys = ['columnAchieved', 'columnDesignation', 'columnReward', 'columnPayStatus', 'columnPaymentDate', 'columnRemarks'];
    this.translate
      .get([...keys, ...achievedKeys].filter(k => k !== '#').map(k => 'incomeStatement.' + k))
      .pipe(takeUntil(this.destroyed$))
      .subscribe(t => {
        const label = (k: string) => (k === '#' ? '#' : t['incomeStatement.' + k]);
        // instant(), not t[...]: the get() above only fetches the column keys.
        const done = this.translate.instant('incomeStatement.statusAchieved');
        const inProgress = this.translate.instant('incomeStatement.statusInProgress');
        const tierTone = (v: string | number): BadgeTone => (v === done ? 'success' : v === inProgress ? 'warning' : 'default');
        const tierKeys = ['n', 'volume', 'designation', 'reward', 'left', 'right', 'status'];
        this.rewardTierColumns = tierKeys.map((key, i) => ({
          key, label: label(keys[i]), type: 'text' as const, ...(key === 'status' ? { type: 'badge' as const, badgeTone: tierTone } : {})
        }));
        const paid = this.translate.instant('incomeStatement.payStatusPaid');
        const payTone = (v: string | number): BadgeTone => (v === paid ? 'success' : 'warning');
        const achKeys = ['date', 'designation', 'reward', 'payStatus', 'paymentDate', 'remarks'];
        this.achievedColumns = achKeys.map((key, i) => ({
          key, label: label(achievedKeys[i]), type: 'text' as const, ...(key === 'payStatus' ? { type: 'badge' as const, badgeTone: payTone } : {})
        }));
      });
  }

  private buildDirectColumns(): void {
    const keys = ['DateTime', 'AssociateId', 'AssociateName', 'Amount', 'DirectIncome'];
    const rowKeys = ['dateTime', 'associateId', 'name', 'amount', 'directIncome'];
    this.translate
      .get(keys.map(k => 'incomeStatement.column' + k))
      .pipe(takeUntil(this.destroyed$))
      .subscribe(t => {
        this.statementColumns = rowKeys.map((key, i) => ({ key, label: t['incomeStatement.column' + keys[i]], type: 'text' as const, bold: IDENTITY_KEYS.includes(key) }));
      });
  }

  private buildRoyaltyColumns(): void {
    const keys = ['Date', 'NewLeftBusiness', 'NewRightBusiness', 'RoyaltyBase', 'SlabPct', 'RoyaltyBonus'];
    const rowKeys = ['date', 'newLeft', 'newRight', 'royaltyBase', 'slabPct', 'royaltyBonus'];
    this.translate
      .get(keys.map(k => 'incomeStatement.column' + k))
      .pipe(takeUntil(this.destroyed$))
      .subscribe(t => {
        this.statementColumns = rowKeys.map((key, i) => ({ key, label: t['incomeStatement.column' + keys[i]], type: 'text' as const, bold: IDENTITY_KEYS.includes(key) }));
      });
  }

  private buildSponsorMatchingColumns(): void {
    const keys = ['Date', 'AssociateId', 'AssociateName', 'MatchingIncome', 'SponsorMatchingIncome'];
    const rowKeys = ['date', 'associateId', 'name', 'matchingIncome', 'sponsorMatchingIncome'];
    this.translate
      .get(keys.map(k => 'incomeStatement.column' + k))
      .pipe(takeUntil(this.destroyed$))
      .subscribe(t => {
        this.statementColumns = rowKeys.map((key, i) => ({ key, label: t['incomeStatement.column' + keys[i]], type: 'text' as const, bold: IDENTITY_KEYS.includes(key) }));
      });
  }

  private rewardText(amount: number, perk: string | null): string {
    return [this.formatCurrency(amount), perk].filter(Boolean).join(' ');
  }

  // Compact INR for bar labels: 1,500,000 -> "₹15 L", 120,000,000 -> "₹12 Cr".
  private shortInr(n: number): string {
    return n >= 1e7 ? `₹${+(n / 1e7).toFixed(2)} Cr` : `₹${+(n / 1e5).toFixed(2)} L`;
  }

  private loadRewardTiers(): void {
    this.loadError = false;
    this.page = null;
    this.incomeStatementService.rewardTiers().subscribe({
      next: tiers => {
        const firstOpen = tiers.findIndex(t => !t.status);
        this.rewardTierRows = tiers.map((t, i) => {
          const state = t.status ? 'achieved' : i === firstOpen ? 'progress' : 'pending';
          return {
            n: String(t.tierLevel),
            volume: this.formatCurrency(t.matchingBusiness),
            designation: t.designation ?? '—',
            reward: this.rewardText(t.reward, t.perkDescription),
            left: this.shortInr(t.requiredLeftBusiness),
            right: this.shortInr(t.requiredRightBusiness),
            status: this.translate.instant(state === 'achieved' ? 'incomeStatement.statusAchieved' : state === 'progress' ? 'incomeStatement.statusInProgress' : 'incomeStatement.statusPending')
          };
        });
        // The tier being worked toward: its legs' remaining volume vs the tier's own threshold.
        const next = tiers.find(t => !t.status);
        const pct = (left: number) => (next && next.matchingBusiness > 0 ? Math.round(Math.min(100, Math.max(0, (1 - left / next.matchingBusiness) * 100))) : 0);
        this.nextTier = next ? {
          designation: next.designation ?? '—',
          reward: this.rewardText(next.reward, next.perkDescription),
          legs: [
            { labelKey: 'incomeStatement.colLeftLeg', pct: pct(next.requiredLeftBusiness), toGo: this.shortInr(next.requiredLeftBusiness) },
            { labelKey: 'incomeStatement.colRightLeg', pct: pct(next.requiredRightBusiness), toGo: this.shortInr(next.requiredRightBusiness) }
          ]
        } : null;
        const achievedTiers = tiers.filter(t => t.status);
        this.currentRank = achievedTiers.length ? (achievedTiers[achievedTiers.length - 1].designation ?? '—') : '—';
      },
      error: () => (this.loadError = true)
    });
    this.incomeStatementService.rewardBusiness().subscribe({
      next: b => {
        this.rewardCards = [
          { labelKey: 'incomeStatement.totalLeftBusiness', value: this.formatCurrency(b.totalLeft) },
          { labelKey: 'incomeStatement.totalRightBusiness', value: this.formatCurrency(b.totalRight) },
          { labelKey: 'incomeStatement.paidLeftBusiness', value: this.formatCurrency(b.paidLeft) },
          { labelKey: 'incomeStatement.paidRightBusiness', value: this.formatCurrency(b.paidRight) },
          { labelKey: 'incomeStatement.newLeftBusiness', value: this.formatCurrency(b.newLeft) },
          { labelKey: 'incomeStatement.newRightBusiness', value: this.formatCurrency(b.newRight) }
        ];
      },
      error: () => (this.loadError = true)
    });
    this.incomeStatementService.rewardsAchieved(this.dateFrom, this.dateTo).subscribe({
      next: rows => {
        this.achievedRows = rows.map(r => ({
          date: this.formatDate(r.achievedDate, DATE_FORMAT) ?? r.achievedDate,
          designation: r.designation ?? '—',
          reward: this.rewardText(r.reward, r.perkDescription),
          payStatus: this.translate.instant(r.paid ? 'incomeStatement.payStatusPaid' : 'incomeStatement.payStatusUnpaid'),
          paymentDate: r.paymentDate ? formatIst(r.paymentDate) : '—',
          remarks: r.remarks ?? '—'
        }));
      },
      error: () => (this.loadError = true)
    });
  }

  private buildMatchingColumns(): void {
    const keys = ['columnPeriod', ...MATCHING_KEYS.map(k => k + 'Abbr'), 'columnMatchingBusiness', 'columnMatchingIncome']
      .map(k => 'incomeStatement.' + k);
    this.translate
      .get(keys)
      .pipe(takeUntil(this.destroyed$))
      .subscribe(t => {
        const cols = ['period', ...MATCHING_KEYS, 'matchingBusiness', 'matchingIncome'];
        this.statementColumns = cols.map((key, i) => ({ key, label: t[keys[i]], type: 'text' as const, bold: IDENTITY_KEYS.includes(key) }));
      });
  }

  // Each tab is its own route (see app.routes.ts), so tabs stay deep-linkable.
  onTabChange(id: string): void {
    this.router.navigateByUrl(TAB_ROUTES.find(t => t.id === id)?.path ?? '/income-statement');
  }

  onCycleIdChange(value: string): void {
    this.cycleId = value;
    this.loadPage();
  }

  onDateRangeChange(r: { from: string; to: string }): void {
    this.dateFrom = r.from;
    this.dateTo = r.to;
    this.loadPage();
  }

  onStatusChange(value: string): void {
    this.status = value;
    this.loadPage();
  }

  // Design Decision 1 (see plan header): a dedicated, unfiltered, one-time lookup -- independent
  // of the main filtered/paginated load below -- so the cycle dropdown's option list doesn't
  // shift as the user changes tabs/filters. A lookup failure only degrades this dropdown to its
  // "All cycles" option; it never sets loadError, since it doesn't block the itemized table.
  private loadCycleOptions(): void {
    this.incomeStatementService.list({}, 0, CYCLE_LOOKUP_SIZE).subscribe({
      next: res => {
        const byCycleId = new Map<string, CycleOption>();
        for (const entry of res.entries) {
          if (!entry.cyclePeriodStart) {
            continue;
          }
          if (!byCycleId.has(entry.cycleId)) {
            byCycleId.set(entry.cycleId, {
              cycleId: entry.cycleId,
              cyclePeriodStart: entry.cyclePeriodStart,
              cyclePeriodEnd: entry.cyclePeriodEnd
            });
          }
        }
        this.cycles = Array.from(byCycleId.values()).sort((a, b) => b.cyclePeriodStart.localeCompare(a.cyclePeriodStart));
      },
      error: () => {
        this.cycles = [];
      }
    });
  }

  private loadPage(): void {
    if (this.activeIncomeType === 'REWARD') {
      this.loadRewardTiers();
      return;
    }
    this.loadError = false;
    if (this.activeIncomeType === 'DOWNLINE') {
      this.page = null;
      this.incomeStatementService.downlineIncome(this.dateFrom, this.dateTo).subscribe({
        next: rows => {
          this.downlineAll = rows;
          const byCycle = new Map<string, CycleOption>();
          rows.forEach(r => r.cyclePeriodStart && !byCycle.has(r.cycleId) &&
            byCycle.set(r.cycleId, { cycleId: r.cycleId, cyclePeriodStart: r.cyclePeriodStart, cyclePeriodEnd: r.cyclePeriodEnd }));
          this.downlineCycles = [...byCycle.values()].sort((a, b) => b.cyclePeriodStart.localeCompare(a.cyclePeriodStart));
          this.updateDownlineRows();
        },
        error: () => (this.loadError = true)
      });
      return;
    }
    if (this.activeIncomeType === 'ALL') {
      this.page = null;
      this.incomeStatementService.summary(this.dateFrom, this.dateTo).subscribe({
        next: rows => {
          this.summaryAll = rows;
          this.summaryCycles = rows.filter(r => r.cyclePeriodStart)
            .map(r => ({ cycleId: r.cycleId, cyclePeriodStart: r.cyclePeriodStart!, cyclePeriodEnd: r.cyclePeriodEnd }))
            .sort((a, b) => b.cyclePeriodStart.localeCompare(a.cyclePeriodStart));
          if (!this.summaryCycles.some(c => c.cycleId === this.summaryCycleId)) this.summaryCycleId = '';
          this.updateSummaryRows();
        },
        error: () => (this.loadError = true)
      });
      return;
    }
    const filters: AssociateLedgerFilters = {};
    filters.incomeType = this.activeIncomeType as AssociateLedgerFilters['incomeType'];
    if (this.cycleId) {
      filters.cycleId = this.cycleId;
    }
    if (this.status) {
      filters.status = this.status as AssociateLedgerFilters['status'];
    }
    if (this.dateFrom) filters.from = this.dateFrom;
    if (this.dateTo) filters.to = this.dateTo;
    this.incomeStatementService.list(filters, 0, PAGE_SIZE).pipe(
      expand(res => (res.entries.length && (res.page + 1) * res.size < res.totalElements
        ? this.incomeStatementService.list(filters, res.page + 1, PAGE_SIZE) : EMPTY)),
      reduce((acc, res) => ({ ...acc, entries: [...acc.entries, ...res.entries] }))
    ).subscribe({
      next: res => {
        this.page = res;
        this.updateTableRows();
      },
      error: () => (this.loadError = true)
    });
  }

  // Payslip-ladder money formatting (design follow-up, see
  // docs/design/associate_operational_screens/income_statement/DESIGN.md's currency-formatting
  // note): all four money columns are real INR-formatted currency, not raw numbers, and the two
  // deduction columns carry a literal leading minus sign in the mapped string itself -- not a
  // CSS-only ::before -- since the value should carry its own sign rather than relying on CSS to
  // imply arithmetic the data doesn't literally contain.
  // en-US pinned: the app locale abbreviates September to "Sept", breaking the 3-letter month.
  protected formatDate(value: string | null | undefined, format: string = DATE_FORMAT): string | null {
    return this.datePipe.transform(value, format, undefined, 'en-US');
  }

  // A cycle with no end date yet is still running.
  protected formatEndDate(value: string | null | undefined, format: string = DATE_FORMAT): string {
    return this.formatDate(value, format) ?? this.translate.instant('admin.cycleManagement.ongoing');
  }

  protected formatCurrency(amount: number): string {
    return this.currencyPipe.transform(amount, 'INR', 'symbol', '1.0-0') ?? String(amount);
  }

  // Appends the bold Total row (label in the first column, '' elsewhere unless summed).
  private withTotal(rows: Record<string, string>[], keys: string[], sums: Record<string, number>): Record<string, string>[] {
    if (!rows.length) {
      return rows;
    }
    const total: Record<string, string> = Object.fromEntries(keys.map(k => [k, '']));
    total['_total'] = '1';
    total[keys[0]] = this.translate.instant('incomeStatement.totalRow');
    Object.entries(sums).forEach(([k, v]) => (total[k] = this.formatCurrency(v)));
    return [...rows, total];
  }

  private sum(f: (e: AssociateLedgerEntry) => number | null | undefined): number {
    return (this.page?.entries ?? []).reduce((acc, e) => acc + (f(e) ?? 0), 0);
  }

  private updateMatchingRows(): void {
    const n = (v: number | undefined) => this.formatCurrency(v ?? 0);
    this.statementRows = (this.page?.entries ?? []).map((entry, i) => {
      const b = entry.legBreakdown;
      return {
        period: `${this.formatDate(entry.cyclePeriodStart, DATE_FORMAT)} – ${this.formatEndDate(entry.cyclePeriodEnd, DATE_FORMAT)}`,
        bflb: n(b?.bfLeft),
        bfrb: n(b?.bfRight),
        nlb: n(b?.newLeft),
        nrb: n(b?.newRight),
        tlb: n(b?.totalLeft),
        trb: n(b?.totalRight),
        clb: n(b?.calcLeft),
        crb: n(b?.calcRight),
        matchingBusiness: n(b?.matchingBusiness),
        matchingIncome: this.formatCurrency(entry.grossAmount)
      };
    });
    // bf/total/calc columns are balances, not additive: left blank in the Total row.
    this.statementRows = this.withTotal(this.statementRows, ['period', ...MATCHING_KEYS, 'matchingBusiness', 'matchingIncome'], {
      nlb: this.sum(e => e.legBreakdown?.newLeft),
      nrb: this.sum(e => e.legBreakdown?.newRight),
      matchingBusiness: this.sum(e => e.legBreakdown?.matchingBusiness),
      matchingIncome: this.sum(e => e.grossAmount)
    });
  }

  // Royalty is paid on this cycle's matched volume (carry-in excluded): min(new left, new right).
  private royaltyBase(entry: AssociateLedgerEntry): number {
    const b = entry.legBreakdown;
    return b ? Math.min(b.newLeft, b.newRight) : 0;
  }

  // The slab % is not stored on the row; gross = base x slab %, so it is recovered as gross / base.
  private slabPct(entry: AssociateLedgerEntry): string {
    const base = this.royaltyBase(entry);
    return base > 0 ? `${parseFloat(((entry.grossAmount / base) * 100).toFixed(2))}%` : '';
  }

  private updateTableRows(): void {
    if (this.activeIncomeType === 'MATCHING') {
      this.updateMatchingRows();
      return;
    }
    if (this.activeIncomeType === 'ROYALTY') {
      const n = (v: number | undefined) => this.formatCurrency(v ?? 0);
      this.statementRows = (this.page?.entries ?? []).map(entry => ({
        date: `${this.formatDate(entry.cyclePeriodStart, DATE_FORMAT)} – ${this.formatEndDate(entry.cyclePeriodEnd, DATE_FORMAT)}`,
        newLeft: n(entry.legBreakdown?.newLeft),
        newRight: n(entry.legBreakdown?.newRight),
        royaltyBase: n(this.royaltyBase(entry)),
        slabPct: this.slabPct(entry),
        royaltyBonus: this.formatCurrency(entry.grossAmount)
      }));
      this.statementRows = this.withTotal(this.statementRows, ['date', 'newLeft', 'newRight', 'royaltyBase', 'slabPct', 'royaltyBonus'], {
        newLeft: this.sum(e => e.legBreakdown?.newLeft),
        newRight: this.sum(e => e.legBreakdown?.newRight),
        royaltyBonus: this.sum(e => e.grossAmount)
      });
      return;
    }
    if (this.activeIncomeType === 'DIRECT') {
      this.statementRows = (this.page?.entries ?? []).map(entry => ({
        dateTime: formatIst(entry.createdAt),
        // Direct Income is the viewer's sponsees' sales: show who sold and for how much.
        associateId: entry.sponseeUserId ?? '',
        name: entry.sponseeName ?? '',
        amount: this.formatCurrency(entry.saleAmount ?? 0),
        directIncome: this.formatCurrency(entry.grossAmount)
      }));
      this.statementRows = this.withTotal(this.statementRows, ['dateTime', 'associateId', 'name', 'amount', 'directIncome'], {
        amount: this.sum(e => e.saleAmount),
        directIncome: this.sum(e => e.grossAmount)
      });
      return;
    }
    if (this.activeIncomeType === 'SPONSOR_MATCHING') {
      this.statementRows = (this.page?.entries ?? []).map(entry => ({
        date: formatIst(entry.createdAt),
        associateId: entry.sponseeUserId ?? '',
        name: entry.sponseeName ?? '',
        matchingIncome: entry.sponseeMatchingAmount == null ? '' : this.formatCurrency(entry.sponseeMatchingAmount),
        sponsorMatchingIncome: this.formatCurrency(entry.grossAmount)
      }));
      this.statementRows = this.withTotal(this.statementRows, ['date', 'associateId', 'name', 'matchingIncome', 'sponsorMatchingIncome'], {
        matchingIncome: this.sum(e => e.sponseeMatchingAmount),
        sponsorMatchingIncome: this.sum(e => e.grossAmount)
      });
      return;
    }
  }
}
