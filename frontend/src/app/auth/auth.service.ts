import { Injectable, inject } from '@angular/core';
import { AvatarCache } from '../shared/services/avatar-cache';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Router } from '@angular/router';
import { Observable, tap } from 'rxjs';
import { LoginRequest } from './models/login-request.model';
import { LoginResponse } from './models/login-response.model';
import { ADMIN_FAMILY_ROLES } from '../admin/admin.guard';

export type AuthRealm = 'admin' | 'associate';

// Admin and associate sessions live in separate localStorage slots so both can be signed in at
// once in different tabs. Which slot a call uses follows the URL: /admin/** is the admin realm.
// expiresAt is the session deadline on THIS browser's clock (receipt time + token lifetime), so a
// PC clock that is off by minutes can't end the session early or late. Shared by every tab of the
// realm: activity in any tab refreshes the token and pushes the deadline out for all of them.
const KEYS = {
  associate: {
    token: 'plotchain.auth.token', mustChange: 'plotchain.auth.mustChangePassword', role: 'plotchain.auth.role',
    expiresAt: 'plotchain.auth.expiresAt'
  },
  admin: {
    token: 'plotchain.auth.admin.token', mustChange: 'plotchain.auth.admin.mustChange', role: 'plotchain.auth.admin.role',
    expiresAt: 'plotchain.auth.admin.expiresAt'
  }
} as const;
const IMPERSONATING_KEY = 'plotchain.auth.impersonating';
const HANDOFF_KEY = 'plotchain.auth.impersonationHandoff';
const HANDOFF_TTL_MS = 2 * 60 * 1000;

// An impersonation session lives in the impersonated tab's own sessionStorage, so several can run
// side by side (and beside a real associate login in localStorage). Reads prefer the tab's slot.
function read(key: string): string | null {
  return sessionStorage.getItem(key) ?? localStorage.getItem(key);
}
function tabIsImpersonating(): boolean {
  return sessionStorage.getItem(IMPERSONATING_KEY) !== null;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  // Cached profile photos belong to the signed-in user: drop them on every login and logout.
  private avatarCache = inject(AvatarCache);

  constructor(private http: HttpClient, private router: Router) {
    this.claimImpersonationHandoff();
  }

  // Uses the navigation target while one is in flight so guards see the realm of the page being
  // opened, not the page being left.
  currentRealm(): AuthRealm {
    const nav = this.router.getCurrentNavigation();
    const url = nav?.finalUrl?.toString() ?? nav?.extractedUrl?.toString()
      ?? (this.router.navigated ? this.router.url : window.location.pathname);
    return url === '/admin' || url.startsWith('/admin/') || url.startsWith('/admin?') ? 'admin' : 'associate';
  }

  login(userId: string, password: string, realm: AuthRealm = this.currentRealm()): Observable<LoginResponse> {
    const request: LoginRequest = { userId, password };
    return this.http.post<LoginResponse>('/api/auth/login', request).pipe(
      tap(response => {
        // An admin account on the associate login (or the reverse) is rejected like bad credentials.
        if (ADMIN_FAMILY_ROLES.has(response.role) !== (realm === 'admin')) {
          throw new HttpErrorResponse({ status: 401 });
        }
        if (realm === 'associate') {
          // A real login in an impersonated tab ends that tab's impersonation.
          Object.values(KEYS.associate).forEach(k => sessionStorage.removeItem(k));
          sessionStorage.removeItem(IMPERSONATING_KEY);
        }
        this.avatarCache.clear();
        this.store(realm, response);
      })
    );
  }

  logout(realm: AuthRealm = this.currentRealm()): void {
    this.avatarCache.clear();
    const keys = KEYS[realm];
    // Leaving an impersonation clears only this tab; other tabs' sessions stay signed in.
    const storage = realm === 'associate' && tabIsImpersonating() ? sessionStorage : localStorage;
    storage.removeItem(keys.token);
    storage.removeItem(keys.mustChange);
    storage.removeItem(keys.role);
    storage.removeItem(keys.expiresAt);
    if (realm === 'associate') {
      storage.removeItem(IMPERSONATING_KEY);
    }
  }

  private store(realm: AuthRealm, response: LoginResponse, storage: Storage = localStorage): void {
    const keys = KEYS[realm];
    storage.setItem(keys.mustChange, String(response.mustChangePassword));
    storage.setItem(keys.role, response.role);
    this.storeToken(keys, response.token, storage);
  }

  private storeToken(keys: (typeof KEYS)[AuthRealm], token: string, storage: Storage): void {
    storage.setItem(keys.token, token);
    const lifetime = this.tokenLifetimeMs(token);
    // '' (no lifetime in the token) makes sessionDeadline fall back to the token's exp.
    storage.setItem(keys.expiresAt, lifetime === null ? '' : String(Date.now() + lifetime));
  }

  private tokenLifetimeMs(token: string | null): number | null {
    const payload = this.decodePayload(token);
    const exp = payload?.['exp'];
    const iat = payload?.['iat'];
    return typeof exp === 'number' && typeof iat === 'number' ? (exp - iat) * 1000 : null;
  }

  // Inactivity logout (2026-12-03): the token only lives 15 minutes and is renewed while the user
  // is active (IdleTimeoutService). The new token goes back to the slot the old one came from.
  refresh(realm: AuthRealm = this.currentRealm()): Observable<{ token: string }> {
    return this.http.post<{ token: string }>('/api/auth/refresh', {}).pipe(
      tap(({ token }) => {
        if (typeof token !== 'string' || token.split('.').length !== 3) {
          return; // not a token (e.g. a stubbed response): keep the current session as it is
        }
        const keys = KEYS[realm];
        const storage = sessionStorage.getItem(keys.token) !== null ? sessionStorage : localStorage;
        this.storeToken(keys, token, storage);
      })
    );
  }

  // Epoch ms (browser clock) when the session ends without activity, or null when signed out.
  // Sessions from before this change have no stored deadline: fall back to the token's own exp.
  sessionDeadline(realm: AuthRealm = this.currentRealm()): number | null {
    const stored = Number(read(KEYS[realm].expiresAt));
    if (stored > 0) {
      return stored;
    }
    const exp = this.decodePayload(this.getToken(realm))?.['exp'];
    return typeof exp === 'number' ? exp * 1000 : null;
  }

  // Full lifetime of the current token (15 min in production), or null when signed out.
  sessionLifetimeMs(realm: AuthRealm = this.currentRealm()): number | null {
    return this.tokenLifetimeMs(this.getToken(realm));
  }

  // Writes the associate session into the target tab's sessionStorage only; the admin session and
  // any other tab are left alone. The caller passes the same-origin tab it opened for the session.
  impersonate(associateId: string, displayName: string, target: Window): Observable<LoginResponse> {
    return this.http.post<LoginResponse>(`/api/admin/associates/${associateId}/impersonate`, {}).pipe(
      tap(response => {
        this.store('associate', response, target.sessionStorage);
        target.sessionStorage.setItem(IMPERSONATING_KEY, displayName);
      })
    );
  }

  // sessionStorage is per tab, so a link opened in a new tab starts signed out. While impersonating,
  // a link gesture leaves this session in localStorage for HANDOFF_TTL_MS; the next tab with no
  // impersonation of its own claims it once (constructor) and it is deleted.
  stageImpersonationHandoff(): void {
    if (!tabIsImpersonating()) {
      return;
    }
    const items: Record<string, string> = {};
    [...Object.values(KEYS.associate), IMPERSONATING_KEY].forEach(key => {
      const value = sessionStorage.getItem(key);
      if (value !== null) {
        items[key] = value;
      }
    });
    localStorage.setItem(HANDOFF_KEY, JSON.stringify({ at: Date.now(), items }));
  }

  private claimImpersonationHandoff(): void {
    const raw = localStorage.getItem(HANDOFF_KEY);
    if (raw === null || tabIsImpersonating()) {
      return;
    }
    localStorage.removeItem(HANDOFF_KEY);
    try {
      const { at, items } = JSON.parse(raw) as { at: number; items: Record<string, string> };
      if (Date.now() - at < HANDOFF_TTL_MS) {
        Object.entries(items).forEach(([k, v]) => sessionStorage.setItem(k, v));
      }
    } catch {
      // malformed handoff: ignore
    }
  }

  isImpersonating(): boolean {
    return this.currentRealm() === 'associate' && tabIsImpersonating();
  }

  getImpersonatedName(): string | null {
    return sessionStorage.getItem(IMPERSONATING_KEY);
  }

  exitImpersonation(): void {
    this.logout('associate');
  }

  getToken(realm: AuthRealm = this.currentRealm()): string | null {
    return read(KEYS[realm].token);
  }

  getRole(realm: AuthRealm = this.currentRealm()): string | null {
    return read(KEYS[realm].role);
  }

  // Uses the browser-clock deadline, not the token's exp against Date.now(): with 15-minute tokens a
  // PC clock running a quarter hour fast would otherwise treat every fresh login as expired.
  isAuthenticated(realm: AuthRealm = this.currentRealm()): boolean {
    const payload = this.decodePayload(this.getToken(realm));
    if (!payload || typeof payload['exp'] !== 'number') {
      return false;
    }
    return (this.sessionDeadline(realm) ?? 0) > Date.now();
  }

  mustChangePassword(): boolean {
    return read(KEYS[this.currentRealm()].mustChange) === 'true';
  }

  changePassword(currentPassword: string, newPassword: string): Observable<void> {
    return this.http.post<void>('/api/associates/me/password', { currentPassword, newPassword }).pipe(
      tap(() => (tabIsImpersonating() ? sessionStorage : localStorage).setItem(KEYS[this.currentRealm()].mustChange, 'false'))
    );
  }

  // Reads the JWT payload for client-side routing decisions only. The signature is NOT
  // verified here and cannot be — the backend is the only authority on token validity. This
  // exists so an expired token routes to /login without a round-trip, not as a security check.
  private decodePayload(token: string | null): Record<string, unknown> | null {
    if (!token) {
      return null;
    }
    const segments = token.split('.');
    if (segments.length !== 3) {
      return null;
    }
    try {
      const base64 = segments[1].replace(/-/g, '+').replace(/_/g, '/');
      return JSON.parse(atob(base64)) as Record<string, unknown>;
    } catch {
      return null;
    }
  }
}
