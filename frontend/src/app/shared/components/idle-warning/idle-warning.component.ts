import { AfterViewChecked, Component, ElementRef, ViewChild, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { IdleTimeoutService } from '../../../auth/idle-timeout.service';
import { BrandButtonComponent } from '../brand-button/brand-button.component';

// The "you'll be logged out soon" popup for the 15-minute inactivity logout. Rendered once in
// AppComponent; IdleTimeoutService decides when it shows. On scaled-desktop phone screens
// (html.scaled-phone) it is pinned to the pinch-zoomed view at finger size (_idle-warning.scss).
@Component({
  selector: 'app-idle-warning',
  standalone: true,
  imports: [CommonModule, TranslateModule, BrandButtonComponent],
  template: `
    <ng-container *ngIf="idle.warningSeconds$ | async as seconds">
      <div class="idle-warning__overlay"></div>
      <div
        #card
        class="idle-warning"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="idle-warning-title"
        aria-describedby="idle-warning-text"
      >
        <span class="material-symbols-outlined idle-warning__icon" aria-hidden="true">timer</span>
        <h2 class="idle-warning__title" id="idle-warning-title">{{ 'auth.idle.title' | translate }}</h2>
        <p class="idle-warning__text" id="idle-warning-text" aria-live="polite">
          {{ 'auth.idle.countdown' | translate: { seconds: seconds } }}
        </p>
        <div class="idle-warning__actions">
          <app-brand-button variant="ghost" (click)="idle.logoutNow()">{{ 'auth.idle.logoutNow' | translate }}</app-brand-button>
          <app-brand-button variant="primary" (click)="idle.stayLoggedIn()">{{ 'auth.idle.stay' | translate }}</app-brand-button>
        </div>
      </div>
    </ng-container>
  `
})
export class IdleWarningComponent implements AfterViewChecked {
  idle = inject(IdleTimeoutService);
  @ViewChild('card') private card?: ElementRef<HTMLElement>;
  private focused = false;

  // Moves focus to "Stay logged in" when the popup opens, so Enter / a screen reader lands on it.
  ngAfterViewChecked(): void {
    if (!this.card) {
      this.focused = false;
      return;
    }
    if (!this.focused) {
      this.focused = true;
      this.card.nativeElement.querySelectorAll('button')[1]?.focus();
    }
  }
}
