import { Injectable, NgZone, OnDestroy, inject } from '@angular/core';
import { Router } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { AuthRealm, AuthService } from './auth.service';

// Inactivity logout (decided 2026-12-03): admin, associate and impersonation sessions end after
// 15 minutes with no mouse, keyboard, scroll or touch activity in ANY tab of that login.
//
// The deadline is the token's own expiry (AuthService.sessionDeadline), so browser and server agree:
// the backend issues 15-minute tokens and this service renews the token (POST /api/auth/refresh)
// while the user is active. Renewal is throttled to once per REFRESH_AFTER_MS, so the real idle
// window is 14-15 minutes. A token copied out of the browser dies on the server the same way.
export const WARNING_BEFORE_MS = 60 * 1000;
export const REFRESH_AFTER_MS = 60 * 1000;
const ACTIVITY_THROTTLE_MS = 5 * 1000;
const CHECK_EVERY_MS = 1000;
const ACTIVITY_EVENTS = ['mousemove', 'mousedown', 'keydown', 'wheel', 'touchstart', 'scroll'] as const;
const LOGIN_PATHS = ['/login', '/admin/login'];

@Injectable({ providedIn: 'root' })
export class IdleTimeoutService implements OnDestroy {
  private auth = inject(AuthService);
  private router = inject(Router);
  private zone = inject(NgZone);

  // Seconds left while the "you'll be logged out" warning is showing, else null.
  readonly warningSeconds$ = new BehaviorSubject<number | null>(null);

  private started = false;
  private lastActivity = 0;
  private refreshing = false;
  private timer?: ReturnType<typeof setInterval>;
  private readonly onActivity = () => this.activity();
  private readonly onWake = () => this.check();

  start(): void {
    if (this.started) {
      return;
    }
    this.started = true;
    this.zone.runOutsideAngular(() => {
      ACTIVITY_EVENTS.forEach(e => window.addEventListener(e, this.onActivity, { capture: true, passive: true }));
      // Another tab renewed or ended the session, or this one woke from sleep / came back into view.
      window.addEventListener('storage', this.onWake);
      window.addEventListener('focus', this.onWake);
      document.addEventListener('visibilitychange', this.onWake);
      this.timer = setInterval(this.onWake, CHECK_EVERY_MS);
    });
    // Opening or reloading the app counts as activity. It also swaps a long-lived token issued
    // before this change for a 15-minute one.
    this.activity(true);
  }

  ngOnDestroy(): void {
    ACTIVITY_EVENTS.forEach(e => window.removeEventListener(e, this.onActivity, { capture: true }));
    window.removeEventListener('storage', this.onWake);
    window.removeEventListener('focus', this.onWake);
    document.removeEventListener('visibilitychange', this.onWake);
    clearInterval(this.timer);
  }

  // "Stay logged in" on the warning.
  stayLoggedIn(): void {
    this.activity(true);
  }

  // "Log out now" on the warning.
  logoutNow(): void {
    this.endSession(this.auth.currentRealm(), false);
  }

  private activeRealm(): AuthRealm | null {
    const path = this.router.url.split(/[?#]/)[0];
    if (LOGIN_PATHS.includes(path)) {
      return null;
    }
    const realm = this.auth.currentRealm();
    return this.auth.getToken(realm) ? realm : null;
  }

  private activity(force = false): void {
    const now = Date.now();
    if (!force && now - this.lastActivity < ACTIVITY_THROTTLE_MS) {
      return;
    }
    this.lastActivity = now;
    const realm = this.activeRealm();
    if (realm === null || this.refreshing) {
      return;
    }
    const deadline = this.auth.sessionDeadline(realm);
    const lifetime = this.auth.sessionLifetimeMs(realm);
    if (deadline === null || lifetime === null || deadline <= now) {
      return; // already timed out: check() ends the session
    }
    const age = lifetime - (deadline - now);
    if (!force && age < REFRESH_AFTER_MS) {
      return;
    }
    this.refreshing = true;
    // A failed renewal (401) is handled by authInterceptor, which logs out and redirects.
    this.auth.refresh(realm).subscribe({
      next: () => { this.refreshing = false; this.check(); },
      error: () => { this.refreshing = false; }
    });
  }

  private check(): void {
    const realm = this.activeRealm();
    const deadline = realm === null ? null : this.auth.sessionDeadline(realm);
    if (realm === null || deadline === null) {
      this.setWarning(null);
      return;
    }
    const left = deadline - Date.now();
    if (left <= 0) {
      this.endSession(realm, true);
    } else if (left <= WARNING_BEFORE_MS) {
      this.setWarning(Math.ceil(left / 1000));
    } else {
      this.setWarning(null);
    }
  }

  private endSession(realm: AuthRealm, idle: boolean): void {
    this.setWarning(null);
    this.zone.run(() => {
      this.auth.logout(realm);
      this.router.navigate([realm === 'admin' ? '/admin/login' : '/login'],
        idle ? { queryParams: { reason: 'idle' } } : {});
    });
  }

  private setWarning(seconds: number | null): void {
    if (this.warningSeconds$.value !== seconds) {
      this.zone.run(() => this.warningSeconds$.next(seconds));
    }
  }
}
