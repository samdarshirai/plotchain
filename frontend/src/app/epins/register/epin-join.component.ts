import { Component, OnInit, ViewChild, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { BrandingBootstrapService } from '../../core/theme/branding-bootstrap.service';
import { map } from 'rxjs';
import { EPinRegisterService, EPinUnusedRow, JoinResult } from './epin-register.service';
import { toFieldErrors } from '../../core/api/field-errors.model';
import { AssociateProfileFormComponent, AssociateProfileValue } from '../../shared/components/associate-profile-form/associate-profile-form.component';

// Legacy-portal "Join" screen: registers a new member under my tree and spends this pin.
@Component({
  selector: 'app-epin-join',
  standalone: true,
  imports: [CommonModule, TranslateModule, AssociateProfileFormComponent],
  styleUrl: './epin-join.component.scss',
  template: `
    <div class="epin-join" (keydown.escape)="back()" (click)="$event.target === $event.currentTarget && !busy ? back() : null">
     <div class="epin-join__modal" [class.epin-join__modal--done]="result" role="dialog" aria-modal="true"
       [attr.aria-labelledby]="result ? 'epin-join-done-name' : 'epin-join-title'">
      <h1 class="epin-join__title" id="epin-join-title" *ngIf="!result">{{ 'epinRegister.join.title' | translate }}</h1>

      <div class="epin-join__done" *ngIf="result as r">
        <section class="epin-join__deed" aria-labelledby="epin-join-done-name">
          <div class="epin-join__deed-seal">
            <span class="epin-join__deed-seal-label">{{ 'epinRegister.join.userId' | translate }}</span>
            <span class="epin-join__deed-seal-id">{{ r.userId }}</span>
            <svg width="40" height="8" viewBox="0 0 40 8" aria-hidden="true"><path d="M0 4h14M26 4h14" stroke="currentColor" stroke-width="1"></path><path d="M20 0l4 4-4 4-4-4z" fill="currentColor"></path></svg>
          </div>
          <div class="epin-join__deed-body">
            <p class="epin-join__deed-greet">{{ 'epinRegister.join.welcome' | translate }}</p>
            <h2 class="epin-join__deed-name" id="epin-join-done-name">{{ r.name }}</h2>
            <p class="epin-join__deed-line">{{ 'epinRegister.join.joinedAs' | translate: { company: company } }}</p>
            <dl class="epin-join__deed-facts">
              <div><dt>{{ 'epinRegister.join.sponsor' | translate }}</dt><dd class="epin-join__mono">{{ joined.sponsor }}</dd></div>
              <div *ngIf="joined.position"><dt>{{ 'epinRegister.join.placedOn' | translate }}</dt>
                <dd>{{ (joined.position === 'R' ? 'epinRegister.join.placedRight' : 'epinRegister.join.placedLeft') | translate }}</dd></div>
              <div *ngIf="pin"><dt>{{ 'epinRegister.join.joinedWith' | translate }}</dt>
                <dd>{{ (pin.pinType === 'TOPUP' ? 'epinRegister.join.pinTopup' : 'epinRegister.join.pinRegistration') | translate }}</dd></div>
            </dl>
          </div>
        </section>

        <div class="epin-join__perf" aria-hidden="true">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="6" cy="6" r="3"></circle><circle cx="6" cy="18" r="3"></circle><path d="M20 4L8.1 15.9M14.5 14.5L20 20M8.1 8.1L12 12"></path></svg>
          <span class="epin-join__perf-line"></span>
        </div>

        <section class="epin-join__stub" aria-labelledby="epin-join-stub-title">
          <div class="epin-join__stub-head">
            <h3 class="epin-join__stub-title" id="epin-join-stub-title">{{ 'epinRegister.join.handTo' | translate: { name: firstName } }}</h3>
            <span class="epin-join__once">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"></path><circle cx="12" cy="12" r="3"></circle></svg>
              {{ 'epinRegister.join.shownOnce' | translate }}
            </span>
          </div>
          <dl class="epin-join__creds">
            <div class="epin-join__cred" *ngFor="let c of creds">
              <dt>{{ c.label | translate }}</dt>
              <dd class="epin-join__mono">{{ c.value }}</dd>
              <button type="button" class="epin-join__copy" [attr.aria-label]="'epinRegister.join.copyAria' | translate: { label: (c.label | translate) }"
                (click)="copy(c.key, c.value)">{{ (copied === c.key ? 'epinRegister.join.copied' : 'epinRegister.join.copy') | translate }}</button>
            </div>
          </dl>
          <p class="epin-join__stub-note">{{ 'epinRegister.join.stubNote' | translate: { name: firstName } }}</p>
          <div class="epin-join__done-actions">
            <button type="button" class="epin-join__ghost" (click)="copy('all', shareText())">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="1.5"></rect><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"></path></svg>
              {{ (copied === 'all' ? 'epinRegister.join.copiedAll' : 'epinRegister.join.copyAll') | translate }}
            </button>
            <button type="button" class="epin-join__ghost" (click)="shareWhatsApp()">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 20.5l1.3-4.1A8.5 8.5 0 1 1 8 19.4z"></path><path d="M9 9.5c.3 2.4 2.6 4.8 5.2 5.3l1.3-1.3 2 1-.6 1.6c-3.8.3-8.4-4.3-8.2-8.1L10.3 7l1 2z"></path></svg>
              {{ 'epinRegister.join.whatsapp' | translate }}
            </button>
            <button type="button" class="epin-join__submit epin-join__done-back" (click)="back()">{{ 'epinRegister.join.backToPins' | translate }}</button>
          </div>
        </section>

      </div>

      <app-associate-profile-form *ngIf="!result" [showTransactionPassword]="true" [busy]="busy" [error]="error"
        [serverErrors]="serverErrors" [sponsorLookup]="sponsorLookup" (submitted)="submit($event)" (cancelled)="back()">
        <div class="epin-join__seal">
          <div class="epin-join__seal-row">
            <span class="epin-join__eyebrow">{{ 'epinRegister.join.pinNo' | translate }}</span>
            <span class="epin-join__pin">{{ pin?.code ?? '' }}</span>
          </div>
          <div class="epin-join__seal-row epin-join__seal-row--rule">
            <span class="epin-join__eyebrow">{{ 'epinRegister.join.package' | translate }}</span>
            <span class="epin-join__package"><span class="epin-join__package-name">{{ packageName }}</span> INR {{ pin?.pinValue }}</span>
          </div>
        </div>
      </app-associate-profile-form>
     </div>
    </div>
  `
})
export class EPinJoinComponent implements OnInit {
  private service = inject(EPinRegisterService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private translate = inject(TranslateService);
  private branding = inject(BrandingBootstrapService);

  @ViewChild(AssociateProfileFormComponent) profile?: AssociateProfileFormComponent;

  pinId = '';
  pin: EPinUnusedRow | null = null;
  result: JoinResult | null = null;
  error = '';
  busy = false;
  serverErrors: Record<string, string> = {};
  // What the sponsor entered, kept for the success "deed" (the join response carries only id, name and passwords).
  joined = { sponsor: '', position: '', phone: '' };

  sponsorLookup = (id: string) => this.service.recipient(id).pipe(map(r => ({ name: r.name })));

  get packageLabel(): string { return this.pin ? `${this.packageName} (INR ${this.pin.pinValue})` : ''; }

  get packageName(): string {
    return this.pin ? (this.pin.pinType === 'TOPUP' ? 'Top-up' : 'Registration') : '';
  }

  ngOnInit(): void {
    this.pinId = this.route.snapshot.paramMap.get('pinId') ?? '';
    // The list row is masked, so always fetch the unmasked pin (my unused pins, capped at 100).
    this.service.unused('', '', false, 0, 100).subscribe({
      next: res => (this.pin = res.rows.find(r => r.id === this.pinId) ?? null),
      error: () => undefined
    });
  }

  get company(): string {
    return this.branding.getLast()?.displayName?.trim() || this.translate.instant('myAccount.welcomeLetter.companyFallback');
  }

  get firstName(): string { return (this.result?.name ?? '').trim().split(/\s+/)[0]; }

  get creds(): { key: string; label: string; value: string }[] {
    const r = this.result;
    return r ? [
      { key: 'id', label: 'epinRegister.join.userId', value: r.userId },
      { key: 'login', label: 'epinRegister.join.tempPassword', value: r.temporaryPassword },
      { key: 'txn', label: 'epinRegister.join.txnPassword', value: r.transactionPassword }
    ] : [];
  }

  shareText(): string {
    const r = this.result;
    return r ? this.translate.instant('epinRegister.join.shareMessage', {
      company: this.company, name: r.name, id: r.userId, login: r.temporaryPassword, txn: r.transactionPassword
    }) : '';
  }

  // Opens WhatsApp addressed to the new associate's mobile (10-digit Indian numbers get +91).
  shareWhatsApp(): void {
    const digits = this.joined.phone.replace(/\D/g, '');
    const to = digits.length === 10 ? `91${digits}` : digits;
    window.open(`https://wa.me/${to}?text=${encodeURIComponent(this.shareText())}`, '_blank', 'noopener');
  }

  copied = '';
  copy(key: string, text: string): void {
    navigator.clipboard?.writeText(text).then(() => { this.copied = key; setTimeout(() => (this.copied = ''), 1500); }, () => undefined);
  }

  back(): void { this.router.navigate(['/e-pins/view-new']); }

  submit(v: AssociateProfileValue): void {
    this.serverErrors = {};
    this.error = '';
    this.busy = true;
    this.joined = { sponsor: v.sponsorUserId, position: v.position, phone: v.phone };
    this.service.join(this.pinId, { ...v, transactionPassword: v.transactionPassword ?? '' }).subscribe({
      next: r => { this.busy = false; this.result = r; },
      error: (e: HttpErrorResponse) => this.fail(e)
    });
  }

  private fail(e: HttpErrorResponse): void {
    this.busy = false;
    this.profile?.clearTransactionPassword();
    const code = e.error?.code;
    if (e.status === 403 && code === 'EPIN_LOCKED') {
      this.service.lock();
      this.router.navigate(['/e-pins/unlock'], { queryParams: { returnUrl: this.router.url } });
      return;
    }
    if (e.status === 409 && ['PAN_TAKEN', 'AADHAAR_TAKEN'].includes(code)) { setTimeout(() => this.profile?.focusFirstError()); }
    if (e.status === 409 && code === 'PAN_TAKEN') { this.serverErrors['panNumber'] = 'PAN already registered'; return; }
    if (e.status === 409 && code === 'AADHAAR_TAKEN') { this.serverErrors['aadhaarNumber'] = 'Aadhaar already registered'; return; }
    if (e.status === 400 && Object.keys(toFieldErrors(e)).length) { this.serverErrors = toFieldErrors(e); setTimeout(() => this.profile?.focusFirstError()); return; }
    this.error = e.status === 401 ? 'epins.errorPasswordInvalid'
      : e.status === 423 ? 'epins.errorPasswordLocked'
      : e.status === 409 && code === 'TRANSACTION_PASSWORD_NOT_SET' ? 'epins.errorPasswordNotSet'
      : e.status === 404 ? 'epinRegister.join.errorSponsor'
      : e.status === 409 ? 'epinRegister.join.errorConflict'
      : e.status === 400 ? 'epinRegister.join.errorInvalid'
      : 'epins.errorGeneric';
  }
}
