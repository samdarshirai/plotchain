import { AfterViewInit, Component, ElementRef, EventEmitter, Input, OnDestroy, Output, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { Observable } from 'rxjs';
import { BrandingBootstrapService } from '../../../core/theme/branding-bootstrap.service';
import { apiUrl } from '../../../core/api/api-url';

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

// Congratulations card for a newly added associate: a certificate (company mark, the new associate's
// photo or initial, the three sign-in details to copy) with Copy all / WhatsApp / done below it.
// Shared by the associate e-Pin Join screen and the admin Add Associate panel; each host passes the
// uploadPhoto call for its own endpoint, and the photo slot is hidden when none is passed.
@Component({
  selector: 'app-associate-welcome',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  styleUrl: './associate-welcome.component.scss',
  template: `
    <div class="associate-welcome">
      <section class="associate-welcome__cert" aria-labelledby="associate-welcome-name">
        <svg class="associate-welcome__ribbon associate-welcome__ribbon--tl" viewBox="0 0 300 190" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 0H300C200 8 70 60 0 190Z" class="associate-welcome__ribbon-fill"></path>
          <path d="M300 0C196 14 66 70 0 190" class="associate-welcome__ribbon-edge"></path>
          <path d="M260 0C170 20 58 80 0 150" class="associate-welcome__ribbon-line"></path>
        </svg>
        <svg class="associate-welcome__ribbon associate-welcome__ribbon--br" viewBox="0 0 360 150" preserveAspectRatio="none" aria-hidden="true">
          <path d="M360 0V150H0C140 148 280 110 360 0Z" class="associate-welcome__ribbon-fill"></path>
          <path d="M360 0C280 106 140 142 0 150" class="associate-welcome__ribbon-edge"></path>
          <path d="M360 36C292 118 160 146 60 150" class="associate-welcome__ribbon-line"></path>
        </svg>

        <div class="associate-welcome__brand">
          <img *ngIf="logoSrc" class="associate-welcome__logo" [src]="logoSrc" alt="" (error)="logoFailed = true" />
          <span class="associate-welcome__brand-name">{{ company }}</span>
          <span class="associate-welcome__brand-tag" *ngIf="tagline">{{ tagline }}</span>
        </div>

        <div class="associate-welcome__headline">
          <svg class="associate-welcome__laurel" viewBox="0 0 46 80" aria-hidden="true"><ng-container *ngTemplateOutlet="laurel"></ng-container></svg>
          <h2 class="associate-welcome__title">{{ 'epinRegister.join.congratulations' | translate }}</h2>
          <svg class="associate-welcome__laurel associate-welcome__laurel--r" viewBox="0 0 46 80" aria-hidden="true"><ng-container *ngTemplateOutlet="laurel"></ng-container></svg>
        </div>
        <svg class="associate-welcome__swash" viewBox="0 0 300 14" preserveAspectRatio="none" aria-hidden="true">
          <path d="M2 10C80 2 200 2 298 8C220 5 110 6 40 12Z"></path>
        </svg>

        <div class="associate-welcome__body">
          <div class="associate-welcome__portrait">
            <div class="associate-welcome__medallion">
              <div class="associate-welcome__medallion-in">
                <img *ngIf="photoUrl; else initialTpl" class="associate-welcome__photo" [src]="photoUrl" [alt]="'epinRegister.join.photoAlt' | translate: { name: name }" />
                <ng-template #initialTpl><span class="associate-welcome__initial" aria-hidden="true">{{ initial }}</span></ng-template>
              </div>
            </div>
            <ng-container *ngIf="uploadPhoto">
              <input #photoInput type="file" class="associate-welcome__file" accept="image/jpeg,image/png,image/webp"
                (change)="onPhotoPicked($event)" tabindex="-1" aria-hidden="true" />
              <button type="button" class="associate-welcome__photo-btn" [disabled]="photoBusy" (click)="photoInput.click()">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"></path><circle cx="12" cy="13" r="3.5"></circle></svg>
                {{ (photoBusy ? 'epinRegister.join.photoSaving' : photoUrl ? 'epinRegister.join.changePhoto' : 'epinRegister.join.addPhoto') | translate }}
              </button>
              <p class="associate-welcome__photo-error" *ngIf="photoError" role="alert">{{ photoError | translate }}</p>
            </ng-container>
          </div>

          <div class="associate-welcome__main">
            <p class="associate-welcome__dear" id="associate-welcome-name">
              {{ 'epinRegister.join.dear' | translate }} <strong>{{ firstName }},</strong>
            </p>
            <p class="associate-welcome__lede">
              {{ 'epinRegister.join.registeredPre' | translate }}<strong>{{ company }}</strong>{{ 'epinRegister.join.registeredPost' | translate }}
            </p>

            <dl class="associate-welcome__creds">
              <div class="associate-welcome__cred" *ngFor="let c of creds">
                <span class="associate-welcome__cred-icon" aria-hidden="true">
                  <svg *ngIf="c.key === 'id'" viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"></circle><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"></path></svg>
                  <svg *ngIf="c.key === 'login'" viewBox="0 0 24 24"><rect x="4" y="10" width="16" height="11" rx="2"></rect><path d="M8 10V7a4 4 0 0 1 8 0v3"></path><circle cx="12" cy="15" r="1.3" class="associate-welcome__dot"></circle></svg>
                  <svg *ngIf="c.key === 'txn'" viewBox="0 0 24 24"><path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"></path><path d="M8.5 12l2.5 2.5 4.5-5"></path></svg>
                </span>
                <dt>{{ c.label | translate }}</dt>
                <span class="associate-welcome__cred-rule" aria-hidden="true"></span>
                <dd>{{ c.value }}</dd>
                <button type="button" class="associate-welcome__copy" [class.associate-welcome__copy--done]="copied === c.key"
                  [attr.aria-label]="'epinRegister.join.copyAria' | translate: { label: (c.label | translate) }" (click)="copy(c.key, c.value)">
                  <svg *ngIf="copied !== c.key" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="1.5"></rect><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"></path></svg>
                  <svg *ngIf="copied === c.key" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M5 12l5 5 9-10"></path></svg>
                  {{ (copied === c.key ? 'epinRegister.join.copied' : 'epinRegister.join.copy') | translate }}
                </button>
              </div>
            </dl>
            <p class="associate-welcome__once">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"></path><circle cx="12" cy="12" r="3"></circle></svg>
              <span><b>{{ 'epinRegister.join.shownOnceLead' | translate }}</b> {{ 'epinRegister.join.stubNote' | translate: { name: firstName } }}</span>
            </p>
          </div>
        </div>

        <div class="associate-welcome__sign">
          <div class="associate-welcome__sign-rule" aria-hidden="true">
            <svg width="44" height="28" viewBox="0 0 44 28" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round">
              <path d="M2 10l8-6 7 3"></path><path d="M42 10l-8-6-9 4-6 5c-1.5 1.5 0 3.5 2 2.5l5-3"></path><path d="M10 4l-6 12 4 3"></path><path d="M34 4l6 12-6 5"></path>
              <path d="M8 19l3 3c1 1 2.5 0 2-1.2M12 17l4 4c1 1 2.6 0 2-1.3M16 15l4 4c1 1 2.6 0 2-1.3M26 13l8 8c1 1-.5 2.5-1.5 1.5L28 18"></path>
            </svg>
          </div>
          <p>{{ 'epinRegister.join.familyPre' | translate }}<strong>{{ company }}</strong>{{ 'epinRegister.join.familyPost' | translate }}</p>
        </div>
      </section>

      <div class="associate-welcome__actions">
        <button type="button" class="associate-welcome__ghost" (click)="copy('all', shareText())">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="1.5"></rect><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"></path></svg>
          {{ (copied === 'all' ? 'epinRegister.join.copiedAll' : 'epinRegister.join.copyAll') | translate }}
        </button>
        <button type="button" class="associate-welcome__ghost associate-welcome__ghost--wa" (click)="shareWhatsApp()">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 20.5l1.3-4.1A8.5 8.5 0 1 1 8 19.4z"></path><path d="M9 9.5c.3 2.4 2.6 4.8 5.2 5.3l1.3-1.3 2 1-.6 1.6c-3.8.3-8.4-4.3-8.2-8.1L10.3 7l1 2z"></path></svg>
          {{ 'epinRegister.join.whatsapp' | translate }}
        </button>
        <button type="button" class="associate-welcome__done" (click)="done.emit()">{{ doneLabel | translate }}</button>
      </div>
    </div>

    <ng-template #laurel>
      <svg:path d="M34 78C14 66 8 40 22 6" class="associate-welcome__laurel-stem"></svg:path>
      <ng-container *ngFor="let l of laurelLeaves">
        <svg:ellipse [attr.cx]="l.x" [attr.cy]="l.y" rx="6.5" ry="2.6" [attr.transform]="'rotate(' + l.a + ' ' + l.x + ' ' + l.y + ')'"
          [class.associate-welcome__leaf--light]="l.light" class="associate-welcome__leaf"></svg:ellipse>
      </ng-container>
    </ng-template>
  `
})
export class AssociateWelcomeComponent implements AfterViewInit, OnDestroy {
  private host = inject(ElementRef<HTMLElement>);
  private translate = inject(TranslateService);
  private branding = inject(BrandingBootstrapService);

  @Input({ required: true }) userId = '';
  @Input({ required: true }) name = '';
  @Input({ required: true }) temporaryPassword = '';
  @Input({ required: true }) transactionPassword = '';
  @Input() phone: string | null | undefined = '';
  @Input() doneLabel = 'epinRegister.join.backToPins';
  /** Saves the picked photo as the new associate's profile photo. No photo slot when unset. */
  @Input() uploadPhoto?: (file: File) => Observable<void>;
  @Output() done = new EventEmitter<void>();

  copied = '';
  logoFailed = false;
  photoUrl: string | null = null;
  photoBusy = false;
  photoError = '';

  // Two leaves per node along the laurel stem (left leaf darker gold, right leaf lighter).
  readonly laurelLeaves = [[30, 72, -20], [22, 64, -35], [16, 54, -45], [13, 43, -60], [13, 32, -75], [16, 21, -90], [20, 11, -105]]
    .flatMap(([x, y, a]) => [-1, 1].map(side => ({ x: x + side * 6, y: y - 2, a: a + side * 35, light: side > 0 })));

  get company(): string {
    return this.branding.getLast()?.displayName?.trim() || this.translate.instant('myAccount.welcomeLetter.companyFallback');
  }

  get tagline(): string { return this.branding.getLast()?.tagline?.trim() ?? ''; }

  get logoSrc(): string | null {
    const b = this.branding.getLast();
    if (this.logoFailed || !b) return null;
    return b.hasSquareLogo ? apiUrl('/api/company/branding/logo/square') : b.hasWideLogo ? apiUrl('/api/company/branding/logo/wide') : null;
  }

  get firstName(): string { return (this.name ?? '').trim().split(/\s+/)[0]; }

  get initial(): string { return this.firstName.charAt(0).toUpperCase(); }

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

  onPhotoPicked(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (file) this.savePhoto(file);
  }

  // The preview only replaces the initial once the server has kept the photo.
  savePhoto(file: File): void {
    if (!this.uploadPhoto) return;
    if (!PHOTO_TYPES.includes(file.type) || file.size > MAX_PHOTO_BYTES) {
      this.photoError = 'epinRegister.join.photoInvalid';
      return;
    }
    this.photoError = '';
    this.photoBusy = true;
    this.uploadPhoto(file).subscribe({
      next: () => {
        this.photoBusy = false;
        this.revokePhoto();
        this.photoUrl = URL.createObjectURL(file);
      },
      error: () => { this.photoBusy = false; this.photoError = 'epinRegister.join.photoFailed'; }
    });
  }

  // The host dialog keeps the form's scroll position on success; start the card at its top.
  ngAfterViewInit(): void { this.host.nativeElement.scrollIntoView?.({ block: 'start' }); }

  ngOnDestroy(): void { this.revokePhoto(); }

  private revokePhoto(): void {
    if (this.photoUrl) URL.revokeObjectURL(this.photoUrl);
    this.photoUrl = null;
  }
}
