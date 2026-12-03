import { Component, EventEmitter, Input, OnChanges, OnDestroy, OnInit, Output, SimpleChanges, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { forkJoin, of } from 'rxjs';
import { AuthService } from '../../auth/auth.service';
import { PhoneFormViewportService } from '../../core/phone-form-viewport.service';
import { AssociateDirectoryService } from '../associate-directory/associate-directory.service';
import { AdminService } from '../admin.service';
import { AdminAssociateDetail } from '../models/admin-associate-detail.model';
import { AssociateSummary } from '../models/associate-summary.model';
import { CreateAssociateResponse } from '../models/create-associate-response.model';
import { formatIst } from '../../shared/utils/ist-date';
import { toFieldErrors } from '../../core/api/field-errors.model';
import { InlineBannerComponent } from '../../shared/components/inline-banner/inline-banner.component';
import { AssociateProfileFormComponent, AssociateProfileValue } from '../../shared/components/associate-profile-form/associate-profile-form.component';
import { AssociateWelcomeComponent } from '../../shared/components/associate-welcome/associate-welcome.component';

export interface PresetParent {
  parentId: string;
  leg: 'L' | 'R';
  parentUserId: string;
  parentName: string;
}

// The sole associate-provisioning UI, shared by the Associate Directory's "New Associate" button
// and Tree Explorer's click-a-vacant-slot flow. It hosts the same app-associate-profile-form the
// associate e-Pin Join screen uses, so every add-associate path collects the full profile. A
// `presetParent` (vacant tree slot) prefills sponsor + leg; the backend walks that leg to its
// first free slot, which for a vacant slot is the clicked parent itself.
@Component({
  selector: 'app-new-associate-panel',
  standalone: true,
  imports: [CommonModule, TranslateModule, InlineBannerComponent, AssociateProfileFormComponent, AssociateWelcomeComponent],
  template: `
    <div class="new-associate-panel__modal-overlay" *ngIf="open">
      <div class="new-associate-panel__modal" [class.new-associate-panel__modal--done]="provisioned">
        <app-associate-welcome *ngIf="provisioned as result; else provisionFormTemplate"
          [userId]="result.userId" [name]="joined.name" [temporaryPassword]="result.temporaryPassword"
          [transactionPassword]="result.transactionPassword" [phone]="joined.phone" [photoUrl]="photoUrl" [photoFailed]="photoFailed"
          doneLabel="admin.doneButtonLabel" (done)="finishProvisioning()"></app-associate-welcome>

        <ng-template #provisionFormTemplate>
          <div class="new-associate-panel__modal-title">
            {{ (editAssociateId ? 'admin.associateDirectory.editModalTitle' : 'admin.associateDirectory.provisionModalTitle') | translate }}
          </div>
          <p class="new-associate-panel__modal-subtitle">
            {{ (editAssociateId ? 'admin.associateDirectory.editModalSubtitle' : 'admin.associateDirectory.provisionModalSubtitle') | translate }}
          </p>

          <app-inline-banner *ngIf="temporaryPassword" tone="success">
            {{ 'admin.associateDirectory.temporaryPasswordNotice' | translate }}: <strong>{{ temporaryPassword }}</strong>
          </app-inline-banner>
          <app-inline-banner *ngIf="newTransactionPassword" tone="success">
            {{ 'admin.associateDirectory.resetTransactionPasswordDone' | translate }}: <strong>{{ newTransactionPassword }}</strong>
          </app-inline-banner>
          <app-inline-banner *ngIf="resetError" tone="danger">{{ 'admin.associateDirectory.actionError' | translate }}</app-inline-banner>

          <app-inline-banner *ngIf="loadError" tone="danger">{{ 'admin.associateDirectory.editLoadError' | translate }}</app-inline-banner>
          <app-associate-profile-form
            *ngIf="!editAssociateId || initial"
            [sponsorRequired]="!rootMode && hasTreeMember"
            [busy]="busy"
            [error]="submitError"
            [serverErrors]="serverErrors"
            [presetSponsorUserId]="presetParent?.parentUserId ?? ''"
            [presetPosition]="presetParent?.leg ?? ''"
            [placementAssociates]="!rootMode && !editAssociateId && hasTreeMember ? associates : null"
            [presetPlacementUserId]="presetParent?.parentUserId ?? ''"
            [lockPlacement]="!!presetParent"
            [sponsorLookup]="sponsorLookup"
            [initial]="initial"
            [lockSponsor]="!!editAssociateId"
            [showBank]="!!editAssociateId"
            [showPhoto]="!editAssociateId"
            [lockedFields]="lockedFields"
            [submitLabel]="editAssociateId ? 'admin.associateDirectory.editSubmitAction' : 'admin.associateDirectory.provisionSubmitAction'"
            (submitted)="onSubmit($event)"
            (cancelled)="cancel()"
          >
            <ng-container footerStart *ngIf="editAssociateId">
              <button type="button" (click)="resetPassword()">
                {{ 'admin.associateDirectory.resetPasswordAction' | translate }}
              </button>
              <button type="button" (click)="resetTransactionPassword()">
                {{ 'admin.associateDirectory.resetTransactionPasswordAction' | translate }}
              </button>
            </ng-container>
          </app-associate-profile-form>
        </ng-template>
      </div>
    </div>
  `
})
export class NewAssociatePanelComponent implements OnInit, OnChanges, OnDestroy {
  private adminService = inject(AdminService);
  private directoryService = inject(AssociateDirectoryService);
  private translate = inject(TranslateService);
  // Provisioning (not edit) opens full-screen on phones: ask AppComponent for the real phone viewport.
  private phoneForm = inject(PhoneFormViewportService);
  private holdsPhoneViewport = false;
  // A manager edits contact + bank details only; identity and nominee fields stay read-only (server enforces too).
  readonly isManager = inject(AuthService).getRole() === 'MANAGER';
  readonly lockedFields = this.isManager
    ? ['name', 'fatherHusbandName', 'panNumber', 'aadhaarNumber', 'dateOfBirth', 'gender', 'maritalStatus', 'nomineeName', 'nomineeRelation']
    : [];

  @Input() open = false;
  @Input() presetParent: PresetParent | null = null;
  /** Set = edit mode: same form, pre-filled from this associate, saves via the admin update endpoints. */
  @Input() editAssociateId: string | null = null;
  /** Onboarding "create the root user": no sponsor, the new associate becomes the top of the tree. */
  @Input() rootMode = false;
  @Output() closed = new EventEmitter<void>();
  @Output() created = new EventEmitter<CreateAssociateResponse>();
  @Output() saved = new EventEmitter<void>();

  provisioned: CreateAssociateResponse | null = null;
  // The photo picked on the form, saved right after the associate is created (its preview shows on the card).
  photoUrl: string | null = null;
  photoFailed = false;
  // What the admin entered, for the success card (the create response carries only id and passwords).
  joined = { name: '', phone: '' };
  submitError = '';
  serverErrors: Record<string, string> = {};
  busy = false;
  initial: Record<string, string | null> | null = null;
  loadError = false;
  detail: AdminAssociateDetail | null = null;
  readonly formatIst = formatIst;
  temporaryPassword: string | null = null;
  newTransactionPassword: string | null = null;
  resetError = false;
  // Sponsor is required once the tree has a member; admin/manager rows are not tree members, and
  // the root user (the first ASSOCIATE) is created parentless via rootMode during onboarding.
  associates: AssociateSummary[] = [];

  get hasTreeMember(): boolean {
    return this.associates.some(a => a.role === 'ASSOCIATE');
  }

  sponsorLookup = (userId: string) => of(this.associates.find(a => a.userId === userId) ?? null);

  ngOnInit(): void {
    if (this.editAssociateId) { return; } // sponsor is locked in edit mode; no lookup list needed
    this.adminService.listAssociates().subscribe({
      next: associates => (this.associates = associates),
      error: () => {
        // Sponsor name lookup degrading to blank is acceptable -- the backend still validates the sponsor.
      }
    });
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['open']) { this.setPhoneViewport(this.open && !this.editAssociateId); }
    // The form is destroyed while closed (ngIf), so re-opening always starts blank.
    if (changes['open'] && this.open) {
      this.provisioned = null;
      this.clearPhoto();
      this.submitError = '';
      this.serverErrors = {};
      this.busy = false;
      this.initial = null;
      this.loadError = false;
      this.detail = null;
      this.temporaryPassword = this.newTransactionPassword = null;
      this.resetError = false;
      if (this.editAssociateId) { this.loadForEdit(this.editAssociateId); }
    }
  }

  ngOnDestroy(): void { this.setPhoneViewport(false); this.clearPhoto(); }

  private clearPhoto(): void {
    if (this.photoUrl) URL.revokeObjectURL(this.photoUrl);
    this.photoUrl = null;
    this.photoFailed = false;
  }

  // Directory hosts two panel instances; only the one holding the override may release it.
  private setPhoneViewport(on: boolean): void {
    if (on === this.holdsPhoneViewport) return;
    this.holdsPhoneViewport = on;
    this.phoneForm.open.set(on);
  }

  resetPassword(): void {
    if (!this.editAssociateId) return;
    this.resetError = false;
    this.newTransactionPassword = null;
    this.directoryService.resetPassword(this.editAssociateId).subscribe({
      next: res => { this.temporaryPassword = res.temporaryPassword; this.saved.emit(); },
      error: () => (this.resetError = true)
    });
  }

  resetTransactionPassword(): void {
    if (!this.editAssociateId) return;
    if (!window.confirm(this.translate.instant('admin.associateDirectory.resetTransactionPasswordConfirm'))) return;
    this.resetError = false;
    this.temporaryPassword = null;
    this.directoryService.resetTransactionPassword(this.editAssociateId).subscribe({
      next: res => { this.newTransactionPassword = res.temporaryPassword; this.saved.emit(); },
      error: () => (this.resetError = true)
    });
  }

  private loadForEdit(id: string): void {
    const s = this.directoryService;
    forkJoin([s.get(id), s.getProfile(id), s.getNominee(id), s.getBankDetails(id)]).subscribe({
      next: ([d, p, n, b]) => (this.detail = d, this.initial = {
        sponsorUserId: d.sponsorUserId, position: d.position,
        name: p.name, fatherHusbandName: p.fatherHusbandName, panNumber: p.panNumber, aadhaarNumber: p.aadhaarNumber,
        dateOfBirth: p.dateOfBirth, gender: p.gender, maritalStatus: p.maritalStatus,
        email: p.email, phone: p.phone, state: p.state, district: p.district, address: p.address, postalCode: p.postalCode,
        nomineeName: n.nomineeName, nomineeRelation: n.relation,
        bankName: b.bankName, accountHolder: b.accountHolder, accountNumber: b.accountNumber,
        ifscCode: b.ifscCode, accountType: b.accountType ?? 'SAVINGS'
      }),
      error: () => (this.loadError = true)
    });
  }

  cancel(): void {
    this.closed.emit();
  }

  onSubmit(v: AssociateProfileValue): void {
    this.serverErrors = {};
    this.submitError = '';
    this.busy = true;
    if (this.editAssociateId) { this.saveEdit(this.editAssociateId, v); return; }
    const { transactionPassword: _unused, photo, ...request } = v;
    this.joined = { name: v.name, phone: v.phone };
    this.adminService
      .createAssociate({ ...request, sponsorUserId: request.sponsorUserId || undefined, placementUserId: request.placementUserId || undefined, position: request.position || undefined })
      .subscribe({
        next: response => photo ? this.savePhoto(photo, response) : this.showCreated(response),
        error: (err: HttpErrorResponse) => {
          this.busy = false;
          this.handleError(err);
        }
      });
  }

  // The associate exists either way; a failed photo upload only shows a note on the card.
  private savePhoto(photo: File, response: CreateAssociateResponse): void {
    this.adminService.uploadAssociatePhoto(response.associateId, photo).subscribe({
      next: () => { this.photoUrl = URL.createObjectURL(photo); this.showCreated(response); },
      error: () => { this.photoFailed = true; this.showCreated(response); }
    });
  }

  private showCreated(response: CreateAssociateResponse): void {
    this.busy = false;
    this.provisioned = response;
    this.created.emit(response);
  }

  private saveEdit(id: string, v: AssociateProfileValue): void {
    const n = (x: string | null | undefined) => x || null;
    const hasBank = !!(v.bankName || v.accountHolder || v.accountNumber || v.ifscCode);
    forkJoin([
      this.directoryService.updateProfile(id, {
        name: v.name, fatherHusbandName: n(v.fatherHusbandName), panNumber: v.panNumber, aadhaarNumber: v.aadhaarNumber,
        dateOfBirth: n(v.dateOfBirth), gender: n(v.gender), maritalStatus: n(v.maritalStatus),
        phone: n(v.phone), email: n(v.email), address: n(v.address),
        state: n(v.state), district: n(v.district), postalCode: n(v.postalCode)
      }),
      this.isManager ? of(null) : this.directoryService.updateNominee(id, { nomineeName: n(v.nomineeName), relation: n(v.nomineeRelation) }),
      hasBank
        ? this.directoryService.updateBankDetails(id, {
            bankName: v.bankName!, accountHolder: v.accountHolder!, accountNumber: v.accountNumber!,
            ifscCode: v.ifscCode!, accountType: v.accountType as 'CURRENT' | 'SAVINGS'
          })
        : of(null)
    ]).subscribe({
      next: () => {
        this.busy = false;
        this.saved.emit();
        this.closed.emit();
      },
      error: (err: HttpErrorResponse) => {
        this.busy = false;
        if (err.status === 409 && !err.error?.code) { this.serverErrors = { phone: 'Phone number already registered' }; return; }
        if (err.status === 400 && !Object.keys(toFieldErrors(err)).length) { this.submitError = 'admin.associateDirectory.editSaveError'; return; }
        this.handleError(err);
      }
    });
  }

  private handleError(err: HttpErrorResponse): void {
    const code = err.error?.code;
    if (err.status === 409 && code === 'PAN_TAKEN') { this.serverErrors = { panNumber: 'PAN already registered' }; return; }
    if (err.status === 409 && code === 'AADHAAR_TAKEN') { this.serverErrors = { aadhaarNumber: 'Aadhaar already registered' }; return; }
    if (err.status === 400 && Object.keys(toFieldErrors(err)).length) { this.serverErrors = toFieldErrors(err); return; }
    this.submitError = err.status === 404 ? 'epinRegister.join.errorSponsor'
      : err.status === 409 ? this.conflictKey(err.error?.error)
      : err.status === 400 ? 'epinRegister.join.errorInvalid'
      : 'admin.validation.genericSaveError';
  }

  private conflictKey(backendMessage: string | undefined): string {
    if (backendMessage?.startsWith('Placement already occupied')) { return 'admin.validation.placementUnavailable'; }
    if (backendMessage?.startsWith('Position is required')) { return 'admin.validation.positionRequired'; }
    if (backendMessage === 'No rank tiers are configured; an associate cannot be created without a rank') {
      return 'admin.validation.noRankTiersConfigured';
    }
    return 'admin.validation.genericSaveError';
  }

  finishProvisioning(): void {
    this.closed.emit();
  }
}
