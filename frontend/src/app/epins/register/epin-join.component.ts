import { Component, OnDestroy, OnInit, ViewChild, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { map } from 'rxjs';
import { EPinRegisterService, EPinUnusedRow, JoinResult } from './epin-register.service';
import { toFieldErrors } from '../../core/api/field-errors.model';
import { AssociateProfileFormComponent, AssociateProfileValue } from '../../shared/components/associate-profile-form/associate-profile-form.component';
import { AssociateWelcomeComponent } from '../../shared/components/associate-welcome/associate-welcome.component';

// Legacy-portal "Join" screen: registers a new member under my tree and spends this pin.
@Component({
  selector: 'app-epin-join',
  standalone: true,
  imports: [CommonModule, TranslateModule, AssociateProfileFormComponent, AssociateWelcomeComponent],
  styleUrl: './epin-join.component.scss',
  template: `
    <div class="epin-join" (keydown.escape)="back()" (click)="$event.target === $event.currentTarget && !busy ? back() : null">
     <div class="epin-join__modal" [class.epin-join__modal--done]="result" role="dialog" aria-modal="true"
       [attr.aria-labelledby]="result ? 'associate-welcome-name' : 'epin-join-title'">
      <h1 class="epin-join__title" id="epin-join-title" *ngIf="!result">{{ 'epinRegister.join.title' | translate }}</h1>

      <app-associate-welcome *ngIf="result as r" [userId]="r.userId" [name]="r.name" [temporaryPassword]="r.temporaryPassword"
        [transactionPassword]="r.transactionPassword" [phone]="joined.phone" [photoUrl]="photoUrl" [photoFailed]="photoFailed" (done)="back()"></app-associate-welcome>

      <app-associate-profile-form *ngIf="!result" [showTransactionPassword]="true" [showPhoto]="true" [busy]="busy" [error]="error"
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
export class EPinJoinComponent implements OnInit, OnDestroy {
  private service = inject(EPinRegisterService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);

  @ViewChild(AssociateProfileFormComponent) profile?: AssociateProfileFormComponent;

  pinId = '';
  pin: EPinUnusedRow | null = null;
  result: JoinResult | null = null;
  error = '';
  busy = false;
  serverErrors: Record<string, string> = {};
  // The new mobile, kept for the success card's WhatsApp share (the join response carries only id, name and passwords).
  joined = { phone: '' };

  // The photo picked on the form, saved right after the join (its preview shows on the Congratulations card).
  photoUrl: string | null = null;
  photoFailed = false;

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

  back(): void { this.router.navigate(['/e-pins/view-new']); }

  submit(v: AssociateProfileValue): void {
    this.serverErrors = {};
    this.error = '';
    this.busy = true;
    this.joined = { phone: v.phone };
    const { photo, ...request } = v;
    this.service.join(this.pinId, { ...request, transactionPassword: v.transactionPassword ?? '' }).subscribe({
      next: r => photo ? this.savePhoto(photo, r) : this.done(r),
      error: (e: HttpErrorResponse) => this.fail(e)
    });
  }

  // The member exists either way; a failed photo upload only shows a note on the card.
  private savePhoto(photo: File, r: JoinResult): void {
    this.service.joinedPhoto(this.pinId, photo).subscribe({
      next: () => { this.photoUrl = URL.createObjectURL(photo); this.done(r); },
      error: () => { this.photoFailed = true; this.done(r); }
    });
  }

  private done(r: JoinResult): void { this.busy = false; this.result = r; }

  ngOnDestroy(): void { if (this.photoUrl) URL.revokeObjectURL(this.photoUrl); }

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
