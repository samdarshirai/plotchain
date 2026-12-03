import { Component, EventEmitter, Input, Output, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { BrandingBootstrapService } from '../../../core/theme/branding-bootstrap.service';

// Success card for a newly added associate: a dark "deed" (seal with the Associate ID, name, sponsor/side/pin),
// then a tear-off stub with the one-time sign-in details to copy or share on WhatsApp. Shared by the
// associate e-Pin Join screen and the admin Add Associate panel.
@Component({
  selector: 'app-associate-welcome',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  styleUrl: './associate-welcome.component.scss',
  template: `
    <div class="associate-welcome">
      <section class="associate-welcome__deed" aria-labelledby="associate-welcome-name">
        <div class="associate-welcome__deed-seal">
          <span class="associate-welcome__deed-seal-label">{{ 'epinRegister.join.userId' | translate }}</span>
          <span class="associate-welcome__deed-seal-id">{{ userId }}</span>
          <svg width="40" height="8" viewBox="0 0 40 8" aria-hidden="true"><path d="M0 4h14M26 4h14" stroke="currentColor" stroke-width="1"></path><path d="M20 0l4 4-4 4-4-4z" fill="currentColor"></path></svg>
        </div>
        <div class="associate-welcome__deed-body">
          <p class="associate-welcome__deed-greet">{{ 'epinRegister.join.welcome' | translate }}</p>
          <h2 class="associate-welcome__deed-name" id="associate-welcome-name">{{ name }}</h2>
          <p class="associate-welcome__deed-line">{{ 'epinRegister.join.joinedAs' | translate: { company: company } }}</p>
          <dl class="associate-welcome__deed-facts" *ngIf="sponsor || position || pinType">
            <div *ngIf="sponsor"><dt>{{ 'epinRegister.join.sponsor' | translate }}</dt><dd class="associate-welcome__mono">{{ sponsor }}</dd></div>
            <div *ngIf="position"><dt>{{ 'epinRegister.join.placedOn' | translate }}</dt>
              <dd>{{ (position === 'R' ? 'epinRegister.join.placedRight' : 'epinRegister.join.placedLeft') | translate }}</dd></div>
            <div *ngIf="pinType"><dt>{{ 'epinRegister.join.joinedWith' | translate }}</dt>
              <dd>{{ (pinType === 'TOPUP' ? 'epinRegister.join.pinTopup' : 'epinRegister.join.pinRegistration') | translate }}</dd></div>
          </dl>
        </div>
      </section>

      <div class="associate-welcome__perf" aria-hidden="true">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="6" cy="6" r="3"></circle><circle cx="6" cy="18" r="3"></circle><path d="M20 4L8.1 15.9M14.5 14.5L20 20M8.1 8.1L12 12"></path></svg>
        <span class="associate-welcome__perf-line"></span>
      </div>

      <section class="associate-welcome__stub" aria-labelledby="associate-welcome-stub-title">
        <div class="associate-welcome__stub-head">
          <h3 class="associate-welcome__stub-title" id="associate-welcome-stub-title">{{ 'epinRegister.join.handTo' | translate: { name: firstName } }}</h3>
          <span class="associate-welcome__once">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"></path><circle cx="12" cy="12" r="3"></circle></svg>
            {{ 'epinRegister.join.shownOnce' | translate }}
          </span>
        </div>
        <dl class="associate-welcome__creds">
          <div class="associate-welcome__cred" *ngFor="let c of creds">
            <dt>{{ c.label | translate }}</dt>
            <dd class="associate-welcome__mono">{{ c.value }}</dd>
            <button type="button" class="associate-welcome__copy" [attr.aria-label]="'epinRegister.join.copyAria' | translate: { label: (c.label | translate) }"
              (click)="copy(c.key, c.value)">{{ (copied === c.key ? 'epinRegister.join.copied' : 'epinRegister.join.copy') | translate }}</button>
          </div>
        </dl>
        <p class="associate-welcome__stub-note">{{ 'epinRegister.join.stubNote' | translate: { name: firstName } }}</p>
        <div class="associate-welcome__actions">
          <button type="button" class="associate-welcome__ghost" (click)="copy('all', shareText())">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="1.5"></rect><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"></path></svg>
            {{ (copied === 'all' ? 'epinRegister.join.copiedAll' : 'epinRegister.join.copyAll') | translate }}
          </button>
          <button type="button" class="associate-welcome__ghost" (click)="shareWhatsApp()">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 20.5l1.3-4.1A8.5 8.5 0 1 1 8 19.4z"></path><path d="M9 9.5c.3 2.4 2.6 4.8 5.2 5.3l1.3-1.3 2 1-.6 1.6c-3.8.3-8.4-4.3-8.2-8.1L10.3 7l1 2z"></path></svg>
            {{ 'epinRegister.join.whatsapp' | translate }}
          </button>
          <button type="button" class="associate-welcome__done" (click)="done.emit()">{{ doneLabel | translate }}</button>
        </div>
      </section>
    </div>
  `
})
export class AssociateWelcomeComponent {
  private translate = inject(TranslateService);
  private branding = inject(BrandingBootstrapService);

  @Input({ required: true }) userId = '';
  @Input({ required: true }) name = '';
  @Input({ required: true }) temporaryPassword = '';
  @Input({ required: true }) transactionPassword = '';
  @Input() sponsor: string | null | undefined = '';
  @Input() position: string | null | undefined = '';
  /** Set only when the associate joined with an e-Pin. */
  @Input() pinType: string | null | undefined = '';
  @Input() phone: string | null | undefined = '';
  @Input() doneLabel = 'epinRegister.join.backToPins';
  @Output() done = new EventEmitter<void>();

  copied = '';

  get company(): string {
    return this.branding.getLast()?.displayName?.trim() || this.translate.instant('myAccount.welcomeLetter.companyFallback');
  }

  get firstName(): string { return (this.name ?? '').trim().split(/\s+/)[0]; }

  get creds(): { key: string; label: string; value: string }[] {
    return [
      { key: 'id', label: 'epinRegister.join.userId', value: this.userId },
      { key: 'login', label: 'epinRegister.join.tempPassword', value: this.temporaryPassword },
      { key: 'txn', label: 'epinRegister.join.txnPassword', value: this.transactionPassword }
    ];
  }

  shareText(): string {
    return this.translate.instant('epinRegister.join.shareMessage', {
      company: this.company, name: this.name, id: this.userId, login: this.temporaryPassword, txn: this.transactionPassword
    });
  }

  // Opens WhatsApp addressed to the new associate's mobile (10-digit Indian numbers get +91).
  shareWhatsApp(): void {
    const digits = (this.phone ?? '').replace(/\D/g, '');
    const to = digits.length === 10 ? `91${digits}` : digits;
    window.open(`https://wa.me/${to}?text=${encodeURIComponent(this.shareText())}`, '_blank', 'noopener');
  }

  copy(key: string, text: string): void {
    navigator.clipboard?.writeText(text).then(() => { this.copied = key; setTimeout(() => (this.copied = ''), 1500); }, () => undefined);
  }
}
