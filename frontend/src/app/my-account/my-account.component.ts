import { PasswordToggleDirective } from '../shared/directives/password-toggle.directive';
import { apiUrl } from '../core/api/api-url';
import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { CommonModule, CurrencyPipe } from '@angular/common';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import { AssociateProfileService } from '../profile-kyc/associate-profile.service';
import { AssociateKycService } from '../profile-kyc/associate-kyc.service';
import { AssociateProfileResponse, UpdateAssociateProfileRequest } from '../profile-kyc/models/associate-profile.model';
import { AssociateKycStatusResponse, KYC_DOCUMENT_TYPES } from '../profile-kyc/models/associate-kyc-status.model';
import { RewardsService } from './rewards.service';
import { AssociateRankProgress } from './models/associate-rank-progress.model';
import { AssociateBankDetailsService } from './associate-bank-details.service';
import { AssociateNomineeService } from './associate-nominee.service';
import { AssociateNomineeResponse } from './models/associate-nominee.model';
import { AssociatePhotoService } from './associate-photo.service';
import { AvatarComponent } from '../shared/components/avatar/avatar.component';
import { AvatarPhotoService } from '../shared/services/avatar-photo.service';
import { AssociateTransactionPasswordService } from './associate-transaction-password.service';
import { TransactionPasswordStatusResponse } from './models/associate-transaction-password.model';
import { AuthService } from '../auth/auth.service';
import { DigitalIdCardComponent } from './digital-id-card.component';
import { FieldErrorComponent } from '../shared/components/field-error/field-error.component';
import { ErrorSummaryComponent } from '../shared/components/error-summary/error-summary.component';
import { FormIssue, collectIssues, errorMessage, format } from '../shared/validation/validation';
import { InlineBannerComponent } from '../shared/components/inline-banner/inline-banner.component';
import { BrandButtonComponent } from '../shared/components/brand-button/brand-button.component';
import { toFieldErrors } from '../core/api/field-errors.model';
import { BrandingBootstrapService } from '../core/theme/branding-bootstrap.service';
import { CompanyProfileService } from '../setup/steps/company-profile/company-profile.service';
import { CompanyLetterheadResponse } from '../setup/models/company-profile.model';
import { INDIA_STATE_OPTIONS } from '../shared/india-states';

const PROFILE_LABELS = { name: 'Name', phone: 'Phone', email: 'Email', address: 'Address', postalCode: 'Pincode' };
const LOGIN_PW_LABELS = { currentPassword: 'Current password', newPassword: 'New password', confirmPassword: 'Confirm password' };
const TXN_PW_LABELS = { newTransactionPassword: 'New transaction password', confirmTransactionPassword: 'Confirm password' };
const BANK_LABELS = { bankName: 'Bank name', accountHolder: 'Account holder', accountNumber: 'Account number', ifscCode: 'IFSC code' };

// Consolidates /profile (ProfileKycComponent), /rewards (RewardsComponent), and /digital-id-card
// (DigitalIdCardComponent) into one "My Account" screen per Account Consolidation.dc.html
// (claude.ai design project cfbfc37d-4de7-4f26-8b81-923167ca3d33). Each of the three backend
// resources keeps its own service/error surface, matching the three source components'
// independent-failure behavior -- there's still no combined backend endpoint. The id-card GET is
// the exception: it only backs the print-only card now (see DigitalIdCardComponent embedded
// below), so it's fetched lazily on the first "Download ID card" click rather than on init.
//
// Split into 6 sections (Welcome Letter, Profile, Login Password, Transaction Password, Bank
// Details, KYC Details), each its own sibling
// route under /profile (app.routes.ts) and its own sub-item in the sidebar (AssociateSidebarComponent
// / ASSOCIATE_NAV_ITEMS['myAccount'].children) rather than an in-page tab bar -- so each section is
// a real, deep-linkable, back/forward-safe URL (docs/superpowers/plans/can-you-break-down-vectorized-dongarra.md).
// Angular reuses this same component instance across those sibling routes, so `activeTab` is driven
// reactively off ActivatedRoute.data (set per-route below), not read once on init. Rank,
// Verification, and the "Download ID card" header action are Profile-only (not shown on the other
// sections). Bank Details is lazy-loaded on first navigation to that route; Profile/KYC/Welcome
// Letter data all come from the profile/KYC GETs already fired on init, so no extra lazy-load is
// needed for them.
//
// Profile screen redesign ("Viraj Acres" mockup, Profile Screen.dc.html): Login Password and
// Transaction Password were in-page tabs on the Profile section; they are now their own sidebar
// routes (see above), and a profile save that needs a transaction password first navigates to
// /profile/transaction-password. The mockup's hero photo/name/ID card
// is new (`.profile-hero`), absorbing the old `.verification-card`'s associate-ID content; rank
// info is NOT dropped, `.rank-card` just moves to its own full-width row below the hero. Nominee
// is a new sibling resource (own service, own backend table) saved together with the profile form
// under one "Save Changes" button via forkJoin -- not atomic across the two PUTs (ponytail: a
// two-phase commit is unwarranted complexity for a settings form; a partial save surfaces its
// error like any other failed request and the associate can just retry).
@Component({
  selector: 'app-my-account',
  standalone: true,
  imports: [
    PasswordToggleDirective,
    CommonModule, ReactiveFormsModule, TranslateModule, FieldErrorComponent, ErrorSummaryComponent, InlineBannerComponent,
    BrandButtonComponent, DigitalIdCardComponent, AvatarComponent
  ],
  providers: [CurrencyPipe],
  template: `
    <div class="my-account" [class.my-account--profile]="activeTab === 'profile'">
      <p *ngIf="profileLoadError" class="my-account__load-error">{{ 'myAccount.profileLoadError' | translate }}</p>

      <div class="my-account__header" *ngIf="profile && activeTab !== 'profile'">
        <span class="my-account__avatar"><app-avatar [name]="profile.name" /></span>
        <div class="my-account__identity">
          <h1 class="my-account__name">{{ profile.name }}</h1>
          <div class="my-account__meta">
            <span>{{ profile.userId }}</span>
            <span>&middot;</span>
            <span>{{ 'myAccount.joinedOn' | translate: { date: (profile.joinedAt | date: 'd-MMM-yyyy, h:mm:ss a' : '+0530') } }}</span>
            <span *ngIf="kycStatus as k" class="my-account__status" [class.my-account__status--verified]="k.kycStatus === 'VERIFIED'">
              {{ 'myAccount.statusLabel' | translate: { status: kycStatusLabel(k.kycStatus) } }}
            </span>
          </div>
        </div>
      </div>

      <div class="my-account__tab-content">

        <div class="letter-card" *ngIf="activeTab === 'welcomeLetter'">
          <div class="letter-card__header">
            <h2 class="letter-card__title">{{ 'myAccount.welcomeLetter.title' | translate }}</h2>
            <app-brand-button type="button" variant="primary" (click)="printWelcomeLetter()">
              {{ 'myAccount.welcomeLetter.downloadAction' | translate }}
            </app-brand-button>
          </div>
          <ng-container *ngTemplateOutlet="letterBody"></ng-container>
        </div>

        <ng-container *ngIf="activeTab === 'profile' && profile">
          <div class="profile-hero seal-card seal-card--parchment">
            <div class="seal-card__hairline seal-card__hairline--top"></div>
            <div class="seal-card__body profile-hero__body">
              <span class="profile-hero__avatar" *ngIf="!photoObjectUrl">{{ initials }}</span>
              <img class="profile-hero__avatar profile-hero__avatar--photo" *ngIf="photoObjectUrl" [src]="photoObjectUrl" alt="" />
              <div class="profile-hero__identity">
                <div class="seal-card__header">
                  <span class="seal-card__header-rule"></span>
                  <span class="seal-card__header-label">{{ 'myAccount.hero.eyebrow' | translate }}</span>
                </div>
                <div class="profile-hero__name">{{ profile.name }}</div>
                <div class="profile-hero__meta">
                  <span class="profile-hero__code">{{ profile.userId }}</span>
                  <button type="button" class="profile-hero__copy-button" (click)="onCopyCode()">
                    {{ 'myAccount.verification.copyCode' | translate }}
                  </button>
                  <span class="profile-hero__phone" *ngIf="profile.phone">
                    <span class="material-symbols-outlined">call</span>{{ profile.phone }}
                  </span>
                </div>
                <div class="profile-hero__meta profile-hero__meta--secondary">
                  <span>{{ 'myAccount.joinedOn' | translate: { date: (profile.joinedAt | date: 'd-MMM-yyyy, h:mm:ss a' : '+0530') } }}</span>
                  <span *ngIf="kycStatus as k" class="profile-hero__kyc" [class.profile-hero__kyc--verified]="k.kycStatus === 'VERIFIED'">
                    {{ 'myAccount.statusLabel' | translate: { status: kycStatusLabel(k.kycStatus) } }}
                  </span>
                </div>
              </div>
              <div class="profile-hero__actions">
                <span class="my-account__rank-chip" *ngIf="rankProgress as rp">{{ (rp.designation ?? ('dashboard.designationValue' | translate)) }}</span>
                <button type="button" class="profile-hero__print-button" (click)="printIdCard()">
                  {{ 'myAccount.downloadIdCard' | translate }}
                </button>
                <label class="profile-hero__upload-button">
                  {{ 'myAccount.hero.uploadPhoto' | translate }}
                  <input
                    type="file"
                    class="profile-hero__upload-input"
                    accept="image/png,image/jpeg,image/webp"
                    (change)="onPhotoInputChange($event)"
                  />
                </label>
                <button type="button" class="profile-hero__remove-button" *ngIf="photoObjectUrl" (click)="onRemovePhoto()">
                  {{ 'myAccount.hero.removePhoto' | translate }}
                </button>
              </div>
            </div>

            <div class="profile-hero__divider"></div>

            <div class="seal-card__body profile-hero__rank-body">
              <div class="seal-card__header">
                <span class="seal-card__header-rule"></span>
                <span class="seal-card__header-label">{{ 'myAccount.rank.eyebrow' | translate }}</span>
              </div>
              <p *ngIf="rankLoadError" class="my-account__load-error">{{ 'myAccount.rank.loadError' | translate }}</p>
              <ng-container *ngIf="rankProgress as rp">
                <div class="profile-hero__rank-plaque">
                  <div class="rank-card__body">
                    <div class="rank-card__current">
                      <span class="rank-card__figure">{{ (rp.designation ?? ('dashboard.designationValue' | translate)) }}</span>
                      <span class="rank-card__next" *ngIf="rp.nextDesignation">
                        {{ 'myAccount.rank.nextRank' | translate: { designation: rp.nextDesignation, pct: rp.progressPercent } }}
                      </span>
                      <span class="rank-card__next" *ngIf="!rp.nextDesignation">{{ 'myAccount.rank.maxRankReached' | translate }}</span>
                    </div>
                    <div class="rank-card__stat">
                      <span class="rank-card__stat-label">{{ 'myAccount.rank.cumulativeVolumeLabel' | translate }}</span>
                      <span class="rank-card__stat-value">{{ rp.cumulativeMatchedVolume }}</span>
                    </div>
                    <div class="rank-card__stat">
                      <span class="rank-card__stat-label">{{ 'myAccount.rank.volumeToNextRankLabel' | translate }}</span>
                      <span class="rank-card__stat-value rank-card__stat-value--accent">{{ formatCurrency(rp.volumeToNext) }}</span>
                    </div>
                  </div>
                  <div class="rank-card__bar"><div class="rank-card__bar-fill" [style.width.%]="rp.progressPercent"></div></div>
                  <div class="rank-card__bar-labels">
                    <span>{{ (rp.designation ?? ('dashboard.designationValue' | translate)) }} &middot; {{ formatCurrency(rp.cumulativeMatchedVolume) }}</span>
                    <span *ngIf="rp.nextDesignation">{{ rp.nextDesignation }} &middot; {{ formatCurrency(rp.cumulativeMatchedVolume + rp.volumeToNext) }}</span>
                  </div>
                </div>

                <div class="reward-tiers" *ngIf="currentRewardTier as tier">
                  <div class="reward-tiers__header">
                    <span class="reward-tiers__rule"></span>
                    <span class="reward-tiers__label">{{ 'myAccount.rank.rewardTiersEyebrow' | translate }}</span>
                  </div>
                  <div class="reward-tiers__row" [class.reward-tiers__row--achieved]="tier.achieved">
                    <span class="material-symbols-outlined reward-tiers__icon">{{ tier.achieved ? 'check_circle' : 'radio_button_unchecked' }}</span>
                    <span class="reward-tiers__tier">{{ 'myAccount.rank.tierLabel' | translate: { level: tier.tierLevel } }}</span>
                    <span class="reward-tiers__threshold">{{ formatCurrency(tier.volumeThreshold) }}</span>
                    <span class="reward-tiers__cash">{{ formatCurrency(tier.cashReward) }}</span>
                    <span class="reward-tiers__perk">{{ tier.perkDescription }}</span>
                  </div>
                </div>
              </ng-container>
            </div>
            <div class="seal-card__hairline seal-card__hairline--bottom"></div>
          </div>
          <app-field-error [message]="photoUploadError"></app-field-error>

          <form class="detail-card" [formGroup]="form" [class.was-submitted]="profileSubmitted" (ngSubmit)="onSaveChanges()" novalidate>
            <app-error-summary [issues]="profileIssues"></app-error-summary>
            <app-inline-banner *ngIf="saveSuccess" tone="success">{{ 'myAccount.contact.saveSuccess' | translate }}</app-inline-banner>
            <app-inline-banner *ngIf="saveError" tone="danger">{{ saveError }}</app-inline-banner>

            <div class="detail-card__flanking-header">
              <span class="detail-card__flanking-rule"></span>
              <span class="detail-card__flanking-label">{{ 'myAccount.personalDetail.title' | translate }}</span>
              <span class="detail-card__flanking-rule detail-card__flanking-rule--fill"></span>
            </div>
            <div class="detail-card__fields">
              <label class="detail-card__field">
                <span>{{ 'myAccount.personalDetail.nameLabel' | translate }}</span>
                <input type="text" formControlName="name" />
                <app-field-error [message]="fieldError('name')"></app-field-error>
              </label>
              <label class="detail-card__field">
                <span>{{ 'myAccount.personalDetail.fatherHusbandNameLabel' | translate }}</span>
                <input type="text" formControlName="fatherHusbandName" />
              </label>
              <label class="detail-card__field">
                <span>{{ 'myAccount.personalDetail.dobLabel' | translate }}</span>
                <input type="date" formControlName="dateOfBirth" />
              </label>
              <label class="detail-card__field">
                <span>{{ 'myAccount.personalDetail.genderLabel' | translate }}</span>
                <select formControlName="gender">
                  <option value=""></option>
                  <option *ngFor="let g of genderOptions" [value]="g">{{ 'myAccount.personalDetail.gender' + (g | titlecase) | translate }}</option>
                </select>
              </label>
              <label class="detail-card__field">
                <span>{{ 'myAccount.personalDetail.maritalStatusLabel' | translate }}</span>
                <select formControlName="maritalStatus">
                  <option value=""></option>
                  <option *ngFor="let m of maritalStatusOptions" [value]="m">{{ 'myAccount.personalDetail.marital' + (m | titlecase) | translate }}</option>
                </select>
              </label>
            </div>

            <div class="detail-card__flanking-header">
              <span class="detail-card__flanking-rule"></span>
              <span class="detail-card__flanking-label">{{ 'myAccount.contact.title' | translate }}</span>
              <span class="detail-card__flanking-rule detail-card__flanking-rule--fill"></span>
              <span class="detail-card__missing-chip" *ngIf="missingFieldsCount > 0">
                {{ 'myAccount.contact.missingFields' | translate: { count: missingFieldsCount } }}
              </span>
            </div>
            <div class="detail-card__fields">
              <label class="detail-card__field">
                <span>{{ 'myAccount.contact.stateLabel' | translate }}</span>
                <select formControlName="state">
                  <option value=""></option>
                  <option *ngFor="let s of stateOptions" [value]="s">{{ s }}</option>
                </select>
              </label>
              <label class="detail-card__field">
                <span>{{ 'myAccount.contact.districtLabel' | translate }}</span>
                <input type="text" formControlName="district" />
              </label>
              <label class="detail-card__field">
                <span>{{ 'myAccount.contact.addressLabel' | translate }}</span>
                <input type="text" formControlName="address" />
                <app-field-error [message]="fieldError('address')"></app-field-error>
              </label>
              <label class="detail-card__field">
                <span>{{ 'myAccount.contact.postalCodeLabel' | translate }}</span>
                <input type="text" formControlName="postalCode" inputmode="numeric" maxlength="6" />
                <app-field-error [message]="fieldError('postalCode')"></app-field-error>
              </label>
              <label class="detail-card__field">
                <span>{{ 'myAccount.contact.phoneLabel' | translate }}</span>
                <input type="text" formControlName="phone" />
                <app-field-error [message]="fieldError('phone') || emailConflictError"></app-field-error>
              </label>
              <label class="detail-card__field">
                <span>{{ 'myAccount.contact.emailLabel' | translate }}</span>
                <input type="email" formControlName="email" />
                <app-field-error [message]="fieldError('email')"></app-field-error>
              </label>
            </div>

            <div class="detail-card__flanking-header">
              <span class="detail-card__flanking-rule"></span>
              <span class="detail-card__flanking-label">{{ 'myAccount.nominee.title' | translate }}</span>
              <span class="detail-card__flanking-rule detail-card__flanking-rule--fill"></span>
            </div>
            <div class="detail-card__fields" [formGroup]="nomineeForm">
              <label class="detail-card__field">
                <span>{{ 'myAccount.nominee.nomineeNameLabel' | translate }}</span>
                <input type="text" formControlName="nomineeName" />
              </label>
              <label class="detail-card__field">
                <span>{{ 'myAccount.nominee.relationLabel' | translate }}</span>
                <input type="text" formControlName="relation" />
              </label>
            </div>

            <div class="detail-card__flanking-header">
              <span class="detail-card__flanking-rule"></span>
              <span class="detail-card__flanking-label">{{ 'myAccount.authorisation.title' | translate }}</span>
              <span class="detail-card__flanking-rule detail-card__flanking-rule--fill"></span>
            </div>
            <div class="detail-card__fields detail-card__fields--auth">
              <label class="detail-card__field">
                <span>{{ 'myAccount.authorisation.transactionPasswordLabel' | translate }}</span>
                <input type="password" autocomplete="off" appPasswordToggle formControlName="transactionPassword" [placeholder]="'myAccount.authorisation.placeholder' | translate" />
                <span class="detail-card__hint">{{ 'myAccount.authorisation.hint' | translate }}</span>
              </label>
            </div>

            <div class="profile-actions">
              <app-brand-button type="submit" variant="primary">
                {{ 'myAccount.actions.save' | translate }}
              </app-brand-button>
              <button type="button" class="profile-actions__cancel" (click)="onCancelChanges()">
                {{ 'myAccount.actions.cancel' | translate }}
              </button>
            </div>
          </form>
        </ng-container>

        <form class="detail-card" [formGroup]="loginPasswordForm" [class.was-submitted]="loginPwSubmitted" (ngSubmit)="onLoginPasswordSubmit()" novalidate *ngIf="activeTab === 'loginPassword'">
          <app-error-summary [issues]="loginPwIssues"></app-error-summary>
          <div class="detail-card__flanking-header">
            <span class="detail-card__flanking-rule"></span>
            <span class="detail-card__flanking-label">{{ 'myAccount.subtabs.loginPassword' | translate }}</span>
            <span class="detail-card__flanking-rule detail-card__flanking-rule--fill"></span>
          </div>
          <app-inline-banner *ngIf="loginPasswordSaveSuccess" tone="success">{{ 'myAccount.loginPasswordTab.saveSuccess' | translate }}</app-inline-banner>
          <app-inline-banner *ngIf="loginPasswordSaveError" tone="danger">{{ loginPasswordSaveError }}</app-inline-banner>
          <div class="detail-card__fields">
            <label class="detail-card__field">
              <span>{{ 'myAccount.loginPasswordTab.currentLabel' | translate }}</span>
              <input type="password" appPasswordToggle formControlName="currentPassword" autocomplete="current-password" />
              <app-field-error [control]="loginPasswordForm.get('currentPassword')" label="Current password" [submitted]="loginPwSubmitted"></app-field-error>
            </label>
            <label class="detail-card__field">
              <span>{{ 'myAccount.loginPasswordTab.newLabel' | translate }}</span>
              <input type="password" appPasswordToggle formControlName="newPassword" autocomplete="new-password" />
              <app-field-error [control]="loginPasswordForm.get('newPassword')" label="New password" [submitted]="loginPwSubmitted"></app-field-error>
            </label>
            <label class="detail-card__field">
              <span>{{ 'myAccount.loginPasswordTab.confirmLabel' | translate }}</span>
              <input type="password" appPasswordToggle formControlName="confirmPassword" autocomplete="new-password" />
              <app-field-error [control]="loginPasswordForm.get('confirmPassword')" label="Confirm password" [submitted]="loginPwSubmitted"></app-field-error>
            </label>
          </div>
          <div class="profile-actions">
            <app-brand-button type="submit" variant="primary">
              {{ 'myAccount.loginPasswordTab.saveAction' | translate }}
            </app-brand-button>
          </div>
        </form>

        <form class="detail-card" [formGroup]="transactionPasswordForm" [class.was-submitted]="txnPwSubmitted" (ngSubmit)="onTransactionPasswordSubmit()" novalidate *ngIf="activeTab === 'transactionPassword'">
          <app-error-summary [issues]="txnPwIssues"></app-error-summary>
          <div class="detail-card__flanking-header">
            <span class="detail-card__flanking-rule"></span>
            <span class="detail-card__flanking-label">{{ 'myAccount.subtabs.transactionPassword' | translate }}</span>
            <span class="detail-card__flanking-rule detail-card__flanking-rule--fill"></span>
          </div>
          <app-inline-banner *ngIf="transactionPasswordSaveSuccess" tone="success">{{ 'myAccount.transactionPasswordTab.saveSuccess' | translate }}</app-inline-banner>
          <app-inline-banner *ngIf="transactionPasswordSaveError" tone="danger">{{ transactionPasswordSaveError }}</app-inline-banner>
          <p *ngIf="transactionPasswordStatus && !transactionPasswordStatus.isSet" class="detail-card__hint">
            {{ 'myAccount.transactionPasswordTab.notSetHint' | translate }}
          </p>
          <div class="detail-card__fields">
            <label class="detail-card__field" *ngIf="transactionPasswordStatus?.isSet">
              <span>{{ 'myAccount.transactionPasswordTab.currentLabel' | translate }}</span>
              <input type="password" autocomplete="off" appPasswordToggle formControlName="currentTransactionPassword" />
            </label>
            <label class="detail-card__field">
              <span>{{ 'myAccount.transactionPasswordTab.newLabel' | translate }}</span>
              <input type="password" autocomplete="off" appPasswordToggle formControlName="newTransactionPassword" />
              <app-field-error [control]="transactionPasswordForm.get('newTransactionPassword')" label="New transaction password" [submitted]="txnPwSubmitted"></app-field-error>
            </label>
            <label class="detail-card__field">
              <span>{{ 'myAccount.transactionPasswordTab.confirmLabel' | translate }}</span>
              <input type="password" autocomplete="off" appPasswordToggle formControlName="confirmTransactionPassword" />
              <app-field-error [control]="transactionPasswordForm.get('confirmTransactionPassword')" label="Confirm password" [submitted]="txnPwSubmitted"></app-field-error>
            </label>
          </div>
          <div class="profile-actions">
            <app-brand-button type="submit" variant="primary">
              {{ 'myAccount.transactionPasswordTab.saveAction' | translate }}
            </app-brand-button>
          </div>
        </form>

        <form class="bank-card" [formGroup]="bankForm" [class.was-submitted]="bankSubmitted" novalidate *ngIf="activeTab === 'bankDetails'">
          <div class="bank-card__header">
            <span class="bank-card__title">{{ 'myAccount.bankDetails.title' | translate }}</span>
          </div>
          <app-error-summary [issues]="bankIssues"></app-error-summary>
          <p *ngIf="bankLoadError" class="my-account__load-error">{{ 'myAccount.bankDetails.loadError' | translate }}</p>
          <app-inline-banner tone="info">{{ 'myAccount.lockedHint' | translate }}</app-inline-banner>

          <div class="bank-card__fields">
            <label class="bank-card__field">
              <span>{{ 'myAccount.bankDetails.bankNameLabel' | translate }}</span>
              <input type="text" formControlName="bankName" />
              <app-field-error [message]="bankFieldError('bankName')"></app-field-error>
            </label>
            <label class="bank-card__field">
              <span>{{ 'myAccount.bankDetails.accountHolderLabel' | translate }}</span>
              <input type="text" formControlName="accountHolder" />
              <app-field-error [message]="bankFieldError('accountHolder')"></app-field-error>
            </label>
            <label class="bank-card__field">
              <span>{{ 'myAccount.bankDetails.accountNumberLabel' | translate }}</span>
              <input type="text" formControlName="accountNumber" />
              <app-field-error [message]="bankFieldError('accountNumber')"></app-field-error>
            </label>
            <label class="bank-card__field">
              <span>{{ 'myAccount.bankDetails.ifscCodeLabel' | translate }}</span>
              <input type="text" formControlName="ifscCode" />
              <app-field-error [message]="bankFieldError('ifscCode')"></app-field-error>
            </label>
            <label class="bank-card__field">
              <span>{{ 'myAccount.bankDetails.accountTypeLabel' | translate }}</span>
              <select formControlName="accountType">
                <option value="SAVINGS">{{ 'myAccount.bankDetails.accountTypeSavings' | translate }}</option>
                <option value="CURRENT">{{ 'myAccount.bankDetails.accountTypeCurrent' | translate }}</option>
              </select>
            </label>
          </div>
        </form>

        <div class="kyc-card" *ngIf="activeTab === 'kyc'">
          <div class="kyc-card__header">
            <span class="kyc-card__title">{{ 'myAccount.kyc.title' | translate }}</span>
            <span class="kyc-card__count">{{ uploadedDocumentCount }}/{{ documentTypes.length }}</span>
          </div>
          <p *ngIf="kycLoadError" class="my-account__load-error">{{ 'myAccount.kyc.loadError' | translate }}</p>
          <div class="kyc-card__row" *ngFor="let docType of documentTypes">
            <span class="kyc-card__row-label">{{ 'profileKyc.kyc.documentType.' + docType | translate }}</span>
            <span *ngIf="submittedDocument(docType) as doc" class="kyc-card__row-meta">
              {{ 'profileKyc.kyc.submittedOn' | translate: { date: (doc.uploadedAt | date: 'd MMM y, h:mm:ss a' : '+0530') } }}
            </span>
            <span *ngIf="!submittedDocument(docType)" class="kyc-card__row-meta">
              {{ 'profileKyc.kyc.notSubmitted' | translate }}
            </span>
            <label class="kyc-card__upload">
              {{ 'myAccount.kyc.uploadAction' | translate }}
              <input type="file" class="kyc-card__upload-input" [accept]="acceptTypes" (change)="onFileInputChange(docType, $event)" />
            </label>
          </div>
          <app-field-error [message]="kycUploadError"></app-field-error>
          <app-inline-banner *ngIf="kycStatus as k" [tone]="kycStatusTone(k.kycStatus)" class="kyc-card__status-banner">
            {{ 'myAccount.kyc.statusFooter' | translate: { status: kycStatusLabel(k.kycStatus) } }}
          </app-inline-banner>
        </div>

      </div>
    </div>

    <!-- Shared by both the on-screen Welcome Letter tab and its print-only copy below, so the
         logo, dynamic member fields, and company footer are written once. -->
    <ng-template #letterBody>
      <article class="letter-card__body letter-sheet" *ngIf="profile as p">
        <header class="letter-sheet__letterhead">
          <!-- The company's uploaded logo: square if there is one, else the wide one. -->
          <img *ngIf="letterLogoSrc as src" class="letter-sheet__logo"
            [class.letter-sheet__logo--wide]="src === wideLogoSrc" [src]="src" alt="" />
          <p class="letter-sheet__company">{{ letterParams.company }}</p>
        </header>

        <div class="letter-sheet__addressing">
          <address class="letter-sheet__recipient">
            <span class="letter-sheet__recipient-name">{{ p.name }}</span>
            <span>{{ p.address || '—' }}</span>
            <span>{{ 'myAccount.welcomeLetter.contactLabel' | translate }} {{ p.phone || '—' }}</span>
          </address>
          <dl class="letter-sheet__reference">
            <div>
              <dt>{{ 'myAccount.welcomeLetter.memberIdLabel' | translate }}</dt>
              <dd class="letter-sheet__member-id">{{ p.userId }}</dd>
            </div>
            <div *ngIf="p.joinedAt">
              <dt>{{ 'myAccount.welcomeLetter.joinedLabel' | translate }}</dt>
              <dd>{{ p.joinedAt | date: 'd MMMM yyyy' : '+0530' }}</dd>
            </div>
          </dl>
        </div>

        <p class="letter-sheet__greeting">{{ 'myAccount.welcomeLetter.greeting' | translate: { name: p.name } }}</p>
        <p class="letter-sheet__intro">{{ 'myAccount.welcomeLetter.intro' | translate: letterParams }}</p>

        <section class="letter-sheet__terms">
          <h2 class="letter-sheet__terms-title">{{ 'myAccount.welcomeLetter.notesTitle' | translate }}</h2>
          <ol class="letter-sheet__notes">
            <li *ngFor="let key of welcomeLetterNoteKeys">{{ key | translate: letterParams }}</li>
          </ol>
        </section>

        <div class="letter-sheet__closing">
          <p class="letter-sheet__signoff">{{ 'myAccount.welcomeLetter.signoff' | translate }}</p>
          <p class="letter-sheet__regards">{{ 'myAccount.welcomeLetter.regards' | translate }}</p>
          <p class="letter-sheet__signatory">{{ letterParams.company }}</p>
        </div>

        <footer class="letter-sheet__footer" *ngIf="companyLetterhead as c">
          <span *ngIf="c.registeredAddress">{{ c.registeredAddress }}</span>
          <span *ngIf="c.contactPhone">{{ c.contactPhone }}</span>
          <span *ngIf="c.contactEmail">{{ c.contactEmail }}</span>
        </footer>
      </article>
    </ng-template>

    <!-- Always mounted (hidden on screen, shown under @media print in _my-account.scss). Only one
         of the two print targets is in the DOM at a time (gated by printTarget), so print always
         renders exactly the section the caller's Download button asked for. -->
    <div class="my-account__print-card" *ngIf="printTarget === 'idCard'">
      <app-digital-id-card></app-digital-id-card>
    </div>
    <div class="my-account__print-letter" *ngIf="printTarget === 'welcomeLetter'">
      <ng-container *ngTemplateOutlet="letterBody"></ng-container>
    </div>
  `
})
export class MyAccountComponent implements OnInit, OnDestroy {
  readonly logoSrc = apiUrl('/api/company/branding/logo/square');
  readonly wideLogoSrc = apiUrl('/api/company/branding/logo/wide');
  private fb = inject(FormBuilder);
  private associateProfileService = inject(AssociateProfileService);
  private associateKycService = inject(AssociateKycService);
  private associateBankDetailsService = inject(AssociateBankDetailsService);
  private associateNomineeService = inject(AssociateNomineeService);
  private associatePhotoService = inject(AssociatePhotoService);
  private avatarPhotos = inject(AvatarPhotoService);
  private associateTransactionPasswordService = inject(AssociateTransactionPasswordService);
  private authService = inject(AuthService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private rewardsService = inject(RewardsService);
  private translate = inject(TranslateService);
  private currencyPipe = inject(CurrencyPipe);
  private brandingBootstrap = inject(BrandingBootstrapService);
  private companyProfileService = inject(CompanyProfileService);
  private destroyed$ = new Subject<void>();

  readonly documentTypes = KYC_DOCUMENT_TYPES;
  readonly acceptTypes = 'image/png,image/jpeg,image/webp,application/pdf';
  readonly welcomeLetterNoteKeys = [
    'myAccount.welcomeLetter.note1', 'myAccount.welcomeLetter.note2', 'myAccount.welcomeLetter.note3',
    'myAccount.welcomeLetter.note4', 'myAccount.welcomeLetter.note5', 'myAccount.welcomeLetter.note6',
    'myAccount.welcomeLetter.note7', 'myAccount.welcomeLetter.note8', 'myAccount.welcomeLetter.note9'
  ];
  readonly genderOptions = ['MALE', 'FEMALE', 'OTHER'];
  readonly maritalStatusOptions = ['SINGLE', 'MARRIED', 'OTHER'];
  readonly stateOptions = INDIA_STATE_OPTIONS;

  activeTab: 'welcomeLetter' | 'profile' | 'loginPassword' | 'transactionPassword' | 'bankDetails' | 'kyc' = 'profile';
  printTarget: 'idCard' | 'welcomeLetter' = 'idCard';
  private bankDetailsLoaded = false;

  form = this.fb.group({
    name: ['', Validators.required],
    phone: ['', format('phone')],
    email: ['', Validators.email],
    address: [''],
    fatherHusbandName: [''],
    dateOfBirth: [''],
    gender: [''],
    maritalStatus: [''],
    state: [''],
    district: [''],
    postalCode: ['', format('pincode')],
    transactionPassword: ['']
  });

  nomineeForm = this.fb.group({
    nomineeName: [''],
    relation: ['']
  });

  loginPasswordForm = this.fb.group({
    currentPassword: ['', Validators.required],
    newPassword: ['', [Validators.required, Validators.minLength(6)]],
    confirmPassword: ['', Validators.required]
  });

  transactionPasswordForm = this.fb.group({
    currentTransactionPassword: [''],
    newTransactionPassword: ['', [Validators.required, Validators.minLength(6)]],
    confirmTransactionPassword: ['', Validators.required]
  });

  bankForm = this.fb.group({
    bankName: ['', Validators.required],
    accountHolder: ['', Validators.required],
    accountNumber: ['', [Validators.required, format('accountNumber')]],
    ifscCode: ['', [Validators.required, format('ifsc')]],
    accountType: ['SAVINGS', Validators.required]
  });

  profile: AssociateProfileResponse | null = null;
  nominee: AssociateNomineeResponse | null = null;
  kycStatus: AssociateKycStatusResponse | null = null;
  rankProgress: AssociateRankProgress | null = null;
  companyLetterhead: CompanyLetterheadResponse | null = null;

  get letterParams(): { company: string } {
    return { company: this.companyLetterhead?.displayName?.trim() || this.translate.instant('myAccount.welcomeLetter.companyFallback') };
  }

  transactionPasswordStatus: TransactionPasswordStatusResponse | null = null;
  photoObjectUrl: string | null = null;

  /** Highest reward tier the associate has reached (tiers arrive sorted by tierLevel). */
  get currentRewardTier() {
    return this.rankProgress?.rewardTiers.filter(t => t.achieved).pop() ?? null;
  }

  profileLoadError = false;
  kycLoadError = false;
  rankLoadError = false;
  bankLoadError = false;
  saveSuccess = false;
  saveError?: string;
  emailConflictError?: string;
  kycUploadError?: string;
  bankSaveSuccess = false;
  bankSaveError?: string;
  photoUploadError?: string;
  loginPasswordSaveSuccess = false;
  loginPasswordSaveError?: string;
  transactionPasswordSaveSuccess = false;
  transactionPasswordSaveError?: string;
  private serverFieldErrors: Record<string, string> = {};
  private bankServerFieldErrors: Record<string, string> = {};

  ngOnInit(): void {
    // Only contact info is associate-editable; everything else is changed by an admin.
    ['name', 'fatherHusbandName', 'dateOfBirth', 'gender', 'maritalStatus'].forEach(k => this.form.get(k)!.disable());
    this.nomineeForm.disable();
    this.bankForm.disable();
    this.loadProfile();
    this.loadNominee();
    this.loadKycStatus();
    this.loadRankProgress();
    this.loadCompanyLetterhead();
    this.loadTransactionPasswordStatus();
    this.loadPhoto();
    // Angular reuses this component instance when navigating between the 4 sibling /profile
    // routes (see app.routes.ts), so `data` must be subscribed to, not read once -- a plain
    // ngOnInit read would miss every subsequent sidebar sub-item click.
    this.route.data.pipe(takeUntil(this.destroyed$)).subscribe(data => {
      this.activeTab = (data['tab'] as typeof this.activeTab) ?? 'profile';
      if (this.activeTab === 'bankDetails' && !this.bankDetailsLoaded) {
        this.loadBankDetails();
      }
    });
  }

  ngOnDestroy(): void {
    this.destroyed$.next();
    this.destroyed$.complete();
  }

  // Same algorithm as DigitalIdCardComponent.initials()/AuditLogComponent.initials() -- trim ->
  // split on whitespace -> first 2 words -> first letter of each, uppercased.
  get initials(): string {
    const name = this.profile?.name ?? '';
    if (!name.trim()) {
      return '';
    }
    return name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0].toUpperCase()).join('');
  }

  get missingFieldsCount(): number {
    if (!this.profile) {
      return 0;
    }
    return [this.profile.phone, this.profile.email].filter(v => !v).length;
  }

  get uploadedDocumentCount(): number {
    return this.kycStatus?.documents.length ?? 0;
  }

  // Same pattern as AssociateSidebarComponent.showSquareLogo / LoginComponent -- reads the
  // already-fetched APP_INITIALIZER result, no extra HTTP call.
  get showSquareLogo(): boolean {
    return !!this.brandingBootstrap.getLast()?.hasSquareLogo;
  }

  /** Welcome Letter letterhead logo: the square logo, else the wide one, else none. */
  get letterLogoSrc(): string | null {
    const branding = this.brandingBootstrap.getLast();
    return branding?.hasSquareLogo ? this.logoSrc : branding?.hasWideLogo ? this.wideLogoSrc : null;
  }

  profileSubmitted = false;
  profileIssues: FormIssue[] = [];
  loginPwSubmitted = false;
  loginPwIssues: FormIssue[] = [];
  txnPwSubmitted = false;
  txnPwIssues: FormIssue[] = [];
  bankSubmitted = false;
  bankIssues: FormIssue[] = [];

  fieldError(name: string): string | undefined {
    if (this.serverFieldErrors[name]) {
      return this.serverFieldErrors[name];
    }
    const control = this.form.get(name);
    if (!control || !(control.touched || this.profileSubmitted)) {
      return undefined;
    }
    return errorMessage(control, PROFILE_LABELS[name as keyof typeof PROFILE_LABELS]);
  }

  bankFieldError(name: string): string | undefined {
    if (this.bankServerFieldErrors[name]) {
      return this.bankServerFieldErrors[name];
    }
    const control = this.bankForm.get(name);
    if (!control || !(control.touched || this.bankSubmitted)) {
      return undefined;
    }
    return errorMessage(control, BANK_LABELS[name as keyof typeof BANK_LABELS]);
  }

  kycStatusTone(status: string): 'info' | 'warning' | 'success' | 'danger' {
    if (status === 'VERIFIED') return 'success';
    if (status === 'REJECTED') return 'danger';
    return 'info';
  }

  kycStatusLabel(status: string): string {
    return this.translate.instant('profileKyc.kyc.status.' + status);
  }

  submittedDocument(documentType: string) {
    return this.kycStatus?.documents.find(d => d.documentType === documentType);
  }

  formatCurrency(value: number): string {
    return this.currencyPipe.transform(value, 'INR', 'symbol', '1.0-0') ?? String(value);
  }

  onSaveChanges(): void {
    this.profileSubmitted = true;
    this.form.markAllAsTouched();
    this.profileIssues = collectIssues(this.form, PROFILE_LABELS);
    if (this.form.invalid) {
      return;
    }
    this.saveSuccess = false;
    this.saveError = undefined;
    this.emailConflictError = undefined;
    this.serverFieldErrors = {};

    const v = this.form.getRawValue();
    const transactionPassword = v.transactionPassword || null;
    if (!transactionPassword) {
      // Blank: don't hit the server (each guarded PUT would burn a lockout attempt).
      if (this.transactionPasswordStatus && !this.transactionPasswordStatus.isSet) {
        this.router.navigate(['/profile/transaction-password']);
        this.saveError = this.translate.instant('myAccount.transactionPasswordTab.errorNotSet');
      } else {
        this.saveError = this.translate.instant('myAccount.transactionPasswordTab.errorRequired');
      }
      return;
    }
    const profileRequest: UpdateAssociateProfileRequest = {
      phone: v.phone || null, email: v.email || null, address: v.address || null,
      state: v.state || null, district: v.district || null, postalCode: v.postalCode || null,
      transactionPassword
    };

    this.associateProfileService.updateProfile(profileRequest).subscribe({
      next: profileRes => {
        this.profile = profileRes;
        this.saveSuccess = true;
        this.form.patchValue({ transactionPassword: '' });
      },
      error: (err: HttpErrorResponse) => {
        if (String(err.error?.code ?? '').startsWith('TRANSACTION_PASSWORD')) {
          this.saveError = this.transactionPasswordErrorMessage(err, 'profileKyc.saveError');
        } else if (err.status === 409) {
          this.emailConflictError = err.error?.error ?? this.translate.instant('profileKyc.validation.phoneTaken');
        } else if (err.status === 401) {
          this.saveError = err.error?.error ?? this.translate.instant('myAccount.authorisation.hint');
        } else {
          this.serverFieldErrors = toFieldErrors(err);
          this.profileIssues = collectIssues(this.form, PROFILE_LABELS, this.serverFieldErrors);
          this.saveError = this.translate.instant('profileKyc.saveError');
        }
      }
    });
  }

  onCancelChanges(): void {
    if (this.profile) {
      this.form.patchValue({ ...this.profile, transactionPassword: '' });
    }
    if (this.nominee) {
      this.nomineeForm.patchValue(this.nominee);
    }
  }

  onLoginPasswordSubmit(): void {
    this.loginPwSubmitted = true;
    this.loginPasswordForm.markAllAsTouched();
    this.loginPwIssues = collectIssues(this.loginPasswordForm, LOGIN_PW_LABELS);
    if (this.loginPasswordForm.invalid) {
      return;
    }
    const { currentPassword, newPassword, confirmPassword } = this.loginPasswordForm.getRawValue();
    this.loginPasswordSaveSuccess = false;
    this.loginPasswordSaveError = undefined;
    if (newPassword !== confirmPassword) {
      this.loginPasswordSaveError = this.translate.instant('myAccount.loginPasswordTab.mismatch');
      this.loginPwIssues = [{ id: 'confirmPassword', label: 'Confirm password', message: 'Confirm password does not match the new password. Type the same value again.' }];
      return;
    }
    this.authService.changePassword(currentPassword!, newPassword!).subscribe({
      next: () => {
        this.loginPasswordSaveSuccess = true;
        this.loginPasswordForm.reset();
      },
      error: () => (this.loginPasswordSaveError = this.translate.instant('myAccount.loginPasswordTab.saveError'))
    });
  }

  onTransactionPasswordSubmit(): void {
    this.txnPwSubmitted = true;
    this.transactionPasswordForm.markAllAsTouched();
    this.txnPwIssues = collectIssues(this.transactionPasswordForm, TXN_PW_LABELS);
    if (this.transactionPasswordForm.invalid) {
      return;
    }
    const { currentTransactionPassword, newTransactionPassword, confirmTransactionPassword } = this.transactionPasswordForm.getRawValue();
    this.transactionPasswordSaveSuccess = false;
    this.transactionPasswordSaveError = undefined;
    if (newTransactionPassword !== confirmTransactionPassword) {
      this.transactionPasswordSaveError = this.translate.instant('myAccount.transactionPasswordTab.mismatch');
      this.txnPwIssues = [{ id: 'confirmTransactionPassword', label: 'Confirm password', message: 'Confirm password does not match the new transaction password. Type the same value again.' }];
      return;
    }
    this.associateTransactionPasswordService.setPassword({
      currentTransactionPassword: currentTransactionPassword || null,
      newTransactionPassword: newTransactionPassword!
    }).subscribe({
      next: () => {
        this.transactionPasswordSaveSuccess = true;
        this.transactionPasswordForm.reset();
        this.loadTransactionPasswordStatus();
      },
      error: (err: HttpErrorResponse) =>
        (this.transactionPasswordSaveError = this.transactionPasswordErrorMessage(err, 'myAccount.transactionPasswordTab.saveError'))
    });
  }

  private transactionPasswordErrorMessage(e: HttpErrorResponse, fallbackKey: string): string {
    const code = e.error?.code;
    if (e.status === 409 && code === 'TRANSACTION_PASSWORD_NOT_SET') {
      this.router.navigate(['/profile/transaction-password']);
      return this.translate.instant('myAccount.transactionPasswordTab.errorNotSet');
    }
    if (e.status === 423) return this.translate.instant('myAccount.transactionPasswordTab.errorLocked');
    if (e.status === 401) return this.translate.instant('myAccount.transactionPasswordTab.errorInvalid');
    if (code === 'TRANSACTION_PASSWORD_SAME_AS_LOGIN') return this.translate.instant('myAccount.transactionPasswordTab.errorSameAsLogin');
    return this.translate.instant(fallbackKey);
  }

  onPhotoInputChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) {
      this.onPhotoSelected(file);
    }
    input.value = '';
  }

  onPhotoSelected(file: File): void {
    this.photoUploadError = undefined;
    this.associatePhotoService.uploadPhoto(file).subscribe({
      next: () => { this.avatarPhotos.invalidate('me'); this.loadPhoto(); },
      error: (err: HttpErrorResponse) => {
        this.photoUploadError = err.error?.error ?? this.translate.instant('myAccount.hero.photoUploadError');
      }
    });
  }

  onRemovePhoto(): void {
    this.associatePhotoService.removePhoto().subscribe({
      next: () => { this.avatarPhotos.remove('me'); this.photoObjectUrl = null; }
    });
  }

  onFileInputChange(documentType: string, event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) {
      this.onFileSelected(documentType, file);
    }
    input.value = '';
  }

  onFileSelected(documentType: string, file: File): void {
    this.kycUploadError = undefined;
    this.associateKycService.uploadDocument(documentType, file).subscribe({
      next: () => this.loadKycStatus(),
      error: (err: HttpErrorResponse) => {
        this.kycUploadError = err.error?.error ?? this.translate.instant('profileKyc.kyc.uploadError');
      }
    });
  }

  onCopyCode(): void {
    if (this.profile) {
      navigator.clipboard.writeText(this.profile.userId);
    }
  }

  printIdCard(): void {
    this.printTarget = 'idCard';
    window.print();
  }

  printWelcomeLetter(): void {
    this.printTarget = 'welcomeLetter';
    window.print();
  }

  private loadProfile(): void {
    this.profileLoadError = false;
    this.associateProfileService.getProfile().subscribe({
      next: res => {
        this.profile = res;
        this.form.patchValue({ ...res, transactionPassword: '' });
      },
      error: () => (this.profileLoadError = true)
    });
  }

  private loadNominee(): void {
    this.associateNomineeService.getNominee().subscribe({
      next: res => {
        this.nominee = res;
        this.nomineeForm.patchValue({ nomineeName: res.nomineeName, relation: res.relation });
      }
    });
  }

  private loadTransactionPasswordStatus(): void {
    this.associateTransactionPasswordService.getStatus().subscribe({
      next: res => (this.transactionPasswordStatus = res)
    });
  }

  // No error flag: a 404 (no photo uploaded yet) is a normal, expected state, not an error --
  // the avatar just falls back to initials (see the template's photoObjectUrl-gated *ngIf pair).
  private loadPhoto(): void {
    // Shared with every other avatar on screen: one request, and the cache owns the object URL.
    this.avatarPhotos.get('me').subscribe(url => (this.photoObjectUrl = url));
  }

  private loadKycStatus(): void {
    this.kycLoadError = false;
    this.associateKycService.getStatus().subscribe({
      next: res => (this.kycStatus = res),
      error: () => (this.kycLoadError = true)
    });
  }

  private loadRankProgress(): void {
    this.rankLoadError = false;
    this.rewardsService.getMyRankProgress().subscribe({
      next: res => (this.rankProgress = res),
      error: () => (this.rankLoadError = true)
    });
  }

  // No error flag: the letter still renders fine without it (fields fall back to '—'), same as
  // the phone fallback already on the letter's Contact No. row.
  private loadCompanyLetterhead(): void {
    this.companyProfileService.getLetterhead().subscribe({
      next: res => (this.companyLetterhead = res)
    });
  }

  private loadBankDetails(): void {
    this.bankDetailsLoaded = true;
    this.bankLoadError = false;
    this.associateBankDetailsService.getBankDetails().subscribe({
      next: res => this.applyBankDetails(res),
      error: () => (this.bankLoadError = true)
    });
  }

  private applyBankDetails(res: { bankName: string | null; accountHolder: string | null; accountNumber: string | null; ifscCode: string | null; accountType: 'CURRENT' | 'SAVINGS' | null }): void {
    this.bankForm.patchValue({
      bankName: res.bankName ?? '',
      accountHolder: res.accountHolder ?? '',
      accountNumber: res.accountNumber ?? '',
      ifscCode: res.ifscCode ?? '',
      accountType: res.accountType ?? 'SAVINGS'
    });
  }
}
