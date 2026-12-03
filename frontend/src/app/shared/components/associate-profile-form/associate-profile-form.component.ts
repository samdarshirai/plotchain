import { Component, ElementRef, EventEmitter, Input, OnChanges, OnDestroy, OnInit, Output, ViewChild, SimpleChanges, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import { Observable } from 'rxjs';
import { PasswordToggleDirective } from '../../directives/password-toggle.directive';
import { InlineBannerComponent } from '../inline-banner/inline-banner.component';
import { FieldErrorComponent } from '../field-error/field-error.component';
import { AssociateLookupComponent } from '../associate-lookup/associate-lookup.component';
import { AssociateSummary } from '../../../admin/models/associate-summary.model';
import { ErrorSummaryComponent } from '../error-summary/error-summary.component';
import { INDIA_STATE_OPTIONS } from '../../india-states';
import { FormIssue, collectIssues, errorMessage, format } from '../../validation/validation';

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

const LABELS: Record<string, string> = {
  sponsorUserId: 'Sponsor ID', placementUserId: 'Placement ID', position: 'Position', name: 'Name', panNumber: 'PAN', aadhaarNumber: 'Aadhaar number',
  email: 'Email', phone: 'Mobile', state: 'State', district: 'District', address: 'Address', postalCode: 'Pincode',
  transactionPassword: 'Transaction password'
};

export interface AssociateProfileValue {
  sponsorUserId: string;
  placementUserId: string;
  position: string;
  name: string;
  fatherHusbandName: string;
  panNumber: string;
  aadhaarNumber: string;
  dateOfBirth: string | null;
  gender: string;
  maritalStatus: string;
  email: string | null;
  phone: string;
  state: string;
  district: string;
  address: string;
  postalCode: string;
  nomineeName: string;
  nomineeRelation: string;
  transactionPassword?: string;
  /** The picked photo, only with [showPhoto]; the host uploads it once the associate exists. */
  photo?: File;
  // Present only when the form is shown with [showBank] (admin edit).
  bankName?: string;
  accountHolder?: string;
  accountNumber?: string;
  ifscCode?: string;
  accountType?: string;
}

// The one add-associate form: shared by the associate e-Pin Join screen and the admin "Add Associate"
// modal so every path collects the same complete profile. Projected content (e.g. the pin seal) renders
// at the top of the card.
@Component({
  selector: 'app-associate-profile-form',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, TranslateModule, InlineBannerComponent, FieldErrorComponent, ErrorSummaryComponent, PasswordToggleDirective, AssociateLookupComponent],
  styleUrl: './associate-profile-form.component.scss',
  template: `
    <form #formEl class="associate-profile-form" [formGroup]="form" [class.was-submitted]="submitAttempted" (ngSubmit)="submit()" novalidate>
      <div class="associate-profile-form__card">
        <app-error-summary [issues]="issues"></app-error-summary>
        <ng-content></ng-content>

        <section class="associate-profile-form__section associate-profile-form__section--7">
          <h2 class="associate-profile-form__heading">{{ 'epinRegister.join.sponsor' | translate }}</h2>
          <div class="associate-profile-form__grid">
            <label class="associate-profile-form__field"><span>{{ 'epinRegister.join.sponsorId' | translate }} <span class="associate-profile-form__req" *ngIf="sponsorRequired">*</span></span>
              <input class="associate-profile-form__input" formControlName="sponsorUserId" (blur)="lookupSponsor()" />
              <app-field-error [message]="err('sponsorUserId')"></app-field-error>
            </label>
            <label class="associate-profile-form__field">{{ 'epinRegister.join.sponsorName' | translate }}
              <input class="associate-profile-form__input" [value]="sponsorName" readonly />
            </label>
            <label class="associate-profile-form__field" *ngIf="placementAssociates">
              <span>{{ 'epinRegister.join.placementId' | translate }} <small>({{ 'epinRegister.join.optional' | translate }})</small></span>
              <input *ngIf="lockPlacement; else placementPicker" class="associate-profile-form__input" [value]="form.controls.placementUserId.value" readonly />
              <ng-template #placementPicker>
                <app-associate-lookup [associates]="placementOptions" [value]="placementId"
                  [placeholder]="'epinRegister.join.selectPlacement' | translate" (selected)="onPlacement($event)"></app-associate-lookup>
              </ng-template>
              <app-field-error [message]="err('placementUserId')"></app-field-error>
            </label>
            <label class="associate-profile-form__field"><span>{{ 'epinRegister.join.position' | translate }} <span class="associate-profile-form__req" *ngIf="sponsorRequired || placementAssociates">*</span></span>
              <select class="associate-profile-form__input" formControlName="position">
                <option value="">{{ 'epinRegister.join.selectPosition' | translate }}</option>
                <option *ngIf="legAllowed('L')" value="L">{{ 'epinRegister.join.left' | translate }}</option>
                <option *ngIf="legAllowed('R')" value="R">{{ 'epinRegister.join.right' | translate }}</option>
              </select>
              <app-field-error [message]="err('position')"></app-field-error>
            </label>
          </div>
        </section>

        <section class="associate-profile-form__section associate-profile-form__section--12">
          <h2 class="associate-profile-form__heading">{{ 'epinRegister.join.personal' | translate }}</h2>
          <div class="associate-profile-form__grid associate-profile-form__grid--4">
            <label class="associate-profile-form__field"><span>{{ 'epinRegister.join.name' | translate }} <span class="associate-profile-form__req">*</span></span>
              <input class="associate-profile-form__input" formControlName="name" />
              <app-field-error [message]="err('name')"></app-field-error>
            </label>
            <label class="associate-profile-form__field">{{ 'epinRegister.join.fatherHusband' | translate }}
              <input class="associate-profile-form__input" formControlName="fatherHusbandName" />
            </label>
            <label class="associate-profile-form__field"><span>PAN <span class="associate-profile-form__req">*</span></span>
              <input class="associate-profile-form__input" formControlName="panNumber" maxlength="10" />
              <app-field-error [message]="err('panNumber')"></app-field-error>
            </label>
            <label class="associate-profile-form__field"><span>{{ 'epinRegister.join.aadhaar' | translate }} <span class="associate-profile-form__req">*</span></span>
              <input class="associate-profile-form__input" formControlName="aadhaarNumber" maxlength="12" inputmode="numeric" />
              <app-field-error [message]="err('aadhaarNumber')"></app-field-error>
            </label>
            <label class="associate-profile-form__field">{{ 'epinRegister.join.dob' | translate }}
              <input class="associate-profile-form__input" type="date" formControlName="dateOfBirth" />
            </label>
            <label class="associate-profile-form__field">{{ 'epinRegister.join.gender' | translate }}
              <select class="associate-profile-form__input" formControlName="gender">
                <option *ngFor="let g of genders" [value]="g">{{ 'epinRegister.join.genders.' + g | translate }}</option>
              </select>
            </label>
            <label class="associate-profile-form__field">{{ 'epinRegister.join.marital' | translate }}
              <select class="associate-profile-form__input" formControlName="maritalStatus">
                <option *ngFor="let m of maritals" [value]="m">{{ 'epinRegister.join.maritals.' + m | translate }}</option>
              </select>
            </label>
          </div>
        </section>

        <section class="associate-profile-form__section associate-profile-form__section--12" *ngIf="showPhoto">
          <h2 class="associate-profile-form__heading">{{ 'epinRegister.join.photo' | translate }} <small>({{ 'epinRegister.join.optional' | translate }})</small></h2>
          <div class="associate-profile-form__photo">
            <div class="associate-profile-form__photo-frame">
              <img *ngIf="photoPreview; else noPhoto" [src]="photoPreview" [alt]="'epinRegister.join.photoPreviewAlt' | translate" />
              <ng-template #noPhoto>
                <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="8" r="4"></circle><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"></path></svg>
              </ng-template>
            </div>
            <div class="associate-profile-form__photo-side">
              <input #photoInput type="file" class="associate-profile-form__file" accept="image/jpeg,image/png,image/webp"
                (change)="onPhotoPicked($event)" tabindex="-1" aria-hidden="true" />
              <div class="associate-profile-form__photo-actions">
                <button type="button" class="associate-profile-form__photo-btn" (click)="photoInput.click()">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"></path><circle cx="12" cy="13" r="3.5"></circle></svg>
                  {{ (photo ? 'epinRegister.join.changePhoto' : 'epinRegister.join.addPhoto') | translate }}
                </button>
                <button type="button" class="associate-profile-form__photo-remove" *ngIf="photo" (click)="clearPhoto()">{{ 'epinRegister.join.removePhoto' | translate }}</button>
              </div>
              <span class="associate-profile-form__photo-hint">{{ 'epinRegister.join.photoHint' | translate }}</span>
              <app-field-error [message]="photoError ? (photoError | translate) : undefined"></app-field-error>
            </div>
          </div>
        </section>

        <section class="associate-profile-form__section associate-profile-form__section--12">
          <h2 class="associate-profile-form__heading">{{ 'epinRegister.join.contact' | translate }}</h2>
          <div class="associate-profile-form__grid associate-profile-form__grid--4">
            <label class="associate-profile-form__field">{{ 'epinRegister.join.email' | translate }}
              <input class="associate-profile-form__input" type="email" formControlName="email" />
              <app-field-error [message]="err('email')"></app-field-error>
            </label>
            <label class="associate-profile-form__field"><span>{{ 'epinRegister.join.mobile' | translate }} <span class="associate-profile-form__req">*</span></span>
              <input class="associate-profile-form__input" formControlName="phone" inputmode="tel" />
              <app-field-error [message]="err('phone')"></app-field-error>
            </label>
            <label class="associate-profile-form__field"><span>{{ 'epinRegister.join.state' | translate }} <span class="associate-profile-form__req">*</span></span>
              <select class="associate-profile-form__input" formControlName="state">
                <option value="">{{ 'epinRegister.join.selectState' | translate }}</option>
                <option *ngFor="let s of states" [value]="s">{{ s }}</option>
              </select>
              <app-field-error [message]="err('state')"></app-field-error>
            </label>
            <label class="associate-profile-form__field"><span>{{ 'epinRegister.join.district' | translate }} <span class="associate-profile-form__req">*</span></span>
              <input class="associate-profile-form__input" formControlName="district" />
              <app-field-error [message]="err('district')"></app-field-error>
            </label>
            <label class="associate-profile-form__field associate-profile-form__field--wide"><span>{{ 'epinRegister.join.address' | translate }} <span class="associate-profile-form__req">*</span></span>
              <input class="associate-profile-form__input" formControlName="address" />
              <app-field-error [message]="err('address')"></app-field-error>
            </label>
            <label class="associate-profile-form__field">{{ 'epinRegister.join.postalCode' | translate }}
              <input class="associate-profile-form__input" formControlName="postalCode" placeholder="Zip Code" inputmode="numeric" maxlength="6" />
              <app-field-error [message]="err('postalCode')"></app-field-error>
            </label>
          </div>
        </section>

        <section class="associate-profile-form__section associate-profile-form__section--7">
          <h2 class="associate-profile-form__heading">{{ 'epinRegister.join.nominee' | translate }}</h2>
          <div class="associate-profile-form__grid">
            <label class="associate-profile-form__field">{{ 'epinRegister.join.nomineeName' | translate }}
              <input class="associate-profile-form__input" formControlName="nomineeName" />
            </label>
            <label class="associate-profile-form__field">{{ 'epinRegister.join.relation' | translate }}
              <input class="associate-profile-form__input" formControlName="nomineeRelation" />
            </label>
          </div>
        </section>

        <section class="associate-profile-form__section associate-profile-form__section--12" *ngIf="showBank">
          <h2 class="associate-profile-form__heading">{{ 'myAccount.bankDetails.title' | translate }}</h2>
          <div class="associate-profile-form__grid associate-profile-form__grid--4">
            <label class="associate-profile-form__field">{{ 'myAccount.bankDetails.bankNameLabel' | translate }}
              <input class="associate-profile-form__input" formControlName="bankName" />
            </label>
            <label class="associate-profile-form__field">{{ 'myAccount.bankDetails.accountHolderLabel' | translate }}
              <input class="associate-profile-form__input" formControlName="accountHolder" />
            </label>
            <label class="associate-profile-form__field">{{ 'myAccount.bankDetails.accountNumberLabel' | translate }}
              <input class="associate-profile-form__input" formControlName="accountNumber" inputmode="numeric" />
            </label>
            <label class="associate-profile-form__field">{{ 'myAccount.bankDetails.ifscCodeLabel' | translate }}
              <input class="associate-profile-form__input" formControlName="ifscCode" />
            </label>
            <label class="associate-profile-form__field">{{ 'myAccount.bankDetails.accountTypeLabel' | translate }}
              <select class="associate-profile-form__input" formControlName="accountType">
                <option value="SAVINGS">{{ 'myAccount.bankDetails.accountTypeSavings' | translate }}</option>
                <option value="CURRENT">{{ 'myAccount.bankDetails.accountTypeCurrent' | translate }}</option>
              </select>
            </label>
          </div>
        </section>

        <section class="associate-profile-form__section associate-profile-form__section--5" *ngIf="showTransactionPassword">
          <h2 class="associate-profile-form__heading">{{ 'epins.passwordLabel' | translate }}</h2>
          <label class="associate-profile-form__field"><span>{{ 'epins.passwordLabel' | translate }} <span class="associate-profile-form__req">*</span></span>
            <input class="associate-profile-form__input" type="password" appPasswordToggle autocomplete="off" formControlName="transactionPassword" />
            <app-field-error [message]="err('transactionPassword')"></app-field-error>
          </label>
        </section>

        <app-inline-banner *ngIf="error || formError" class="associate-profile-form__banner" tone="danger">{{ (error || formError) | translate }}</app-inline-banner>
      </div>

      <div class="associate-profile-form__footer">
        <div class="associate-profile-form__footer-start"><ng-content select="[footerStart]"></ng-content></div>
        <button type="button" class="associate-profile-form__cancel" (click)="cancelled.emit()">{{ 'epinRegister.join.cancel' | translate }}</button>
        <button type="submit" class="associate-profile-form__submit" [disabled]="busy">{{ submitLabel | translate }}</button>
      </div>
    </form>
  `
})
export class AssociateProfileFormComponent implements OnInit, OnChanges, OnDestroy {
  private fb = inject(FormBuilder);

  /** Join requires a sponsor + leg; admin relaxes it only while the tree is still empty. */
  @Input() sponsorRequired = true;
  @Input() showTransactionPassword = false;
  @Input() busy = false;
  /** Translation key of a banner error shown above the footer. */
  @Input() error = '';
  @Input() submitLabel = 'epinRegister.submit';
  /** Sponsor userId / leg to prefill (e.g. the clicked vacant tree slot). */
  @Input() presetSponsorUserId = '';
  @Input() presetPosition = '';
  /** Associates to choose a placement parent from; null hides the Placement field (join, edit, root). */
  @Input() placementAssociates: AssociateSummary[] | null = null;
  /** Prefilled, read-only placement (clicked vacant tree slot). */
  @Input() presetPlacementUserId = '';
  @Input() lockPlacement = false;
  /** Resolves a sponsor userId to a display name; join and admin use different endpoints. */
  @Input() sponsorLookup: ((userId: string) => Observable<{ name: string } | null>) | null = null;
  /** Field errors from the server, keyed by control name. */
  @Input() serverErrors: Record<string, string> = {};
  /** Values to prefill (admin edit). Nulls become blank. */
  @Input() initial: Partial<Record<keyof AssociateProfileValue, string | null>> | null = null;
  /** Sponsor + leg shown but not editable (tree placement can't change from a form). */
  @Input() lockSponsor = false;
  /** Adds the optional Bank details section (admin edit). */
  @Input() showBank = false;
  /** Adds the optional Photo picker (adding a new associate, not editing). */
  @Input() showPhoto = false;
  /** Form control names rendered read-only (e.g. a manager editing an associate). */
  @Input() lockedFields: string[] = [];
  @Output() submitted = new EventEmitter<AssociateProfileValue>();
  @Output() cancelled = new EventEmitter<void>();

  readonly states = INDIA_STATE_OPTIONS;
  readonly genders = ['MALE', 'FEMALE', 'OTHER'];
  readonly maritals = ['SINGLE', 'MARRIED', 'OTHER'];

  @ViewChild('formEl') private formEl?: ElementRef<HTMLFormElement>;
  formError = '';
  sponsorName = '';
  submitAttempted = false;
  issues: FormIssue[] = [];
  photo: File | null = null;
  photoPreview: string | null = null;
  photoError = '';

  form = this.fb.nonNullable.group({
    sponsorUserId: [''],
    placementUserId: [''],
    position: [''],
    name: ['', Validators.required],
    fatherHusbandName: [''],
    panNumber: ['', [Validators.required, format('pan')]],
    aadhaarNumber: ['', [Validators.required, format('aadhaar')]],
    dateOfBirth: [''],
    gender: ['MALE'],
    maritalStatus: ['SINGLE'],
    email: ['', Validators.email],
    phone: ['', [Validators.required, format('phone')]],
    state: ['', Validators.required],
    district: ['', Validators.required],
    address: ['', Validators.required],
    postalCode: ['', format('pincode')],
    nomineeName: [''],
    nomineeRelation: [''],
    transactionPassword: [''],
    bankName: [''],
    accountHolder: [''],
    accountNumber: [''],
    ifscCode: [''],
    accountType: ['SAVINGS']
  });

  ngOnInit(): void { this.syncValidators(); this.applyPreset(); this.applyInitial(); }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['serverErrors'] && this.submitAttempted) { this.issues = collectIssues(this.form, LABELS, this.serverErrors); }
    if (changes['sponsorRequired'] || changes['placementAssociates'] || changes['showTransactionPassword'] || changes['lockSponsor'] || changes['lockedFields']) { this.syncValidators(); }
    if (changes['initial'] && !changes['initial'].firstChange) { this.applyInitial(); }
    if ((changes['presetSponsorUserId'] || changes['presetPosition']) && !changes['presetSponsorUserId']?.firstChange) { this.applyPreset(); }
  }

  private syncValidators(): void {
    const sponsorValidators = this.sponsorRequired && !this.lockSponsor ? [Validators.required] : [];
    this.form.controls.sponsorUserId.setValidators(sponsorValidators);
    // Placement is optional; position is always needed (it picks the leg to auto-place on).
    this.form.controls.placementUserId.setValidators([]);
    this.form.controls.position.setValidators(sponsorValidators.length || (this.placementAssociates && !this.lockSponsor) ? [Validators.required] : []);
    for (const c of [this.form.controls.sponsorUserId, this.form.controls.position]) {
      if (this.lockSponsor) { c.disable({ emitEvent: false }); } else { c.enable({ emitEvent: false }); }
    }
    for (const name of this.lockedFields) { this.form.get(name)?.disable({ emitEvent: false }); }
    this.form.controls.transactionPassword.setValidators(this.showTransactionPassword ? [Validators.required] : []);
    Object.values(this.form.controls).forEach(c => c.updateValueAndValidity({ emitEvent: false }));
  }

  private applyPreset(): void {
    if (!this.presetSponsorUserId) { return; }
    this.form.patchValue({ sponsorUserId: this.presetSponsorUserId, position: this.presetPosition, placementUserId: this.presetPlacementUserId });
    this.lookupSponsor();
  }

  get placementOptions(): AssociateSummary[] {
    return (this.placementAssociates ?? []).filter(a => a.role === 'ASSOCIATE' && a.freeLegs?.length);
  }

  private get placement(): AssociateSummary | undefined {
    const id = this.form.controls.placementUserId.value;
    return id ? this.placementOptions.find(a => a.userId === id) : undefined;
  }

  get placementId(): string { return this.placement?.id ?? ''; }

  /** Only legs the chosen placement still has free; all legs until one is chosen. */
  legAllowed(leg: string): boolean {
    const p = this.placement;
    return !this.placementAssociates || !p || !!p.freeLegs?.includes(leg);
  }

  onPlacement(a: AssociateSummary | null): void {
    this.form.controls.placementUserId.setValue(a?.userId ?? '');
    this.form.controls.position.setValue(a?.freeLegs?.length === 1 ? a.freeLegs[0] : '');
  }

  private applyInitial(): void {
    if (!this.initial) { return; }
    const v = Object.fromEntries(Object.entries(this.initial).map(([k, x]) => [k, x ?? '']));
    this.form.patchValue(v);
    this.lookupSponsor();
  }

  ngOnDestroy(): void { this.clearPhoto(); }

  onPhotoPicked(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (file) this.pickPhoto(file);
  }

  pickPhoto(file: File): void {
    if (!PHOTO_TYPES.includes(file.type) || file.size > MAX_PHOTO_BYTES) {
      this.photoError = 'epinRegister.join.photoInvalid';
      return;
    }
    this.clearPhoto();
    this.photo = file;
    this.photoPreview = URL.createObjectURL(file);
  }

  clearPhoto(): void {
    if (this.photoPreview) URL.revokeObjectURL(this.photoPreview);
    this.photo = null;
    this.photoPreview = null;
    this.photoError = '';
  }

  /** Back to a blank form (admin modal re-open). */
  reset(): void {
    this.clearPhoto();
    this.form.reset();
    this.sponsorName = '';
    this.submitAttempted = false;
    this.issues = [];
    this.applyPreset();
  }

  /** Scrolls to and focuses the first invalid field (the modal is long; errors can be off-screen). */
  focusFirstError(): void {
    setTimeout(() => {
      const el = this.formEl?.nativeElement.querySelector<HTMLElement>('input.ng-invalid, select.ng-invalid')
        ?? this.formEl?.nativeElement.querySelector<HTMLElement>('.field-error')?.closest('label')?.querySelector<HTMLElement>('input, select');
      el?.scrollIntoView({ block: 'center' });
      el?.focus({ preventScroll: true });
    });
  }

  clearTransactionPassword(): void { this.form.controls.transactionPassword.setValue(''); }

  err(control: string): string | undefined {
    const c = this.form.get(control);
    if (this.serverErrors[control]) { return this.serverErrors[control]; }
    if (!c || !c.invalid || !(c.touched || this.submitAttempted)) { return undefined; }
    return errorMessage(c, LABELS[control]);
  }

  lookupSponsor(): void {
    this.sponsorName = '';
    const id = this.form.controls.sponsorUserId.value.trim();
    if (id && this.sponsorLookup) {
      this.sponsorLookup(id).subscribe({ next: r => (this.sponsorName = r?.name ?? ''), error: () => undefined });
    }
  }

  submit(): void {
    this.submitAttempted = true;
    this.form.markAllAsTouched();
    this.formError = '';
    this.issues = collectIssues(this.form, LABELS);
    if (this.form.invalid) {
      this.formError = '';
      this.focusFirstError();
      return;
    }
    const v = this.form.getRawValue();
    const { transactionPassword, bankName, accountHolder, accountNumber, ifscCode, accountType, ...rest } = v;
    this.submitted.emit({
      ...rest,
      sponsorUserId: v.sponsorUserId.trim(),
      placementUserId: v.placementUserId.trim(),
      name: v.name.trim(),
      dateOfBirth: v.dateOfBirth || null,
      email: v.email.trim() || null,
      ...(this.showTransactionPassword ? { transactionPassword } : {}),
      ...(this.showPhoto && this.photo ? { photo: this.photo } : {}),
      ...(this.showBank ? { bankName, accountHolder, accountNumber, ifscCode, accountType } : {})
    });
  }
}
