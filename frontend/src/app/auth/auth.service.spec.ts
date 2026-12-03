import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { Router } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { AuthService } from './auth.service';
import { LoginResponse } from './models/login-response.model';

describe('AuthService', () => {
  let service: AuthService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule, RouterTestingModule],
      providers: [AuthService]
    });
    service = TestBed.inject(AuthService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
    localStorage.clear();
    sessionStorage.clear();
  });

  function tokenExpiringAt(secondsFromNow: number): string {
    const payload = { sub: 'assoc-1', role: 'ASSOCIATE', exp: Math.floor(Date.now() / 1000) + secondsFromNow };
    const b64 = (o: object) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(payload)}.signature-not-verified-client-side`;
  }

  it('logs in and stores the returned token', () => {
    const token = tokenExpiringAt(3600);
    const mockResponse: LoginResponse = { token, associateId: 'assoc-1', role: 'ASSOCIATE', mustChangePassword: false };

    service.login('jane', 'Password123!').subscribe(res => {
      expect(res.token).toBe(token);
    });

    const req = httpMock.expectOne('/api/auth/login');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ userId: 'jane', password: 'Password123!' });
    req.flush(mockResponse);

    expect(service.getToken()).toBe(token);
    expect(service.isAuthenticated()).toBeTrue();
    expect(service.getRole()).toBe('ASSOCIATE');
  });

  function tokenWithLifetime(lifetimeSeconds: number, extra: object = {}): string {
    const iat = Math.floor(Date.now() / 1000);
    const payload = { sub: 'assoc-1', role: 'ASSOCIATE', iat, exp: iat + lifetimeSeconds, ...extra };
    const b64 = (o: object) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(payload)}.sig`;
  }

  it('stores a browser-clock session deadline of receipt time + token lifetime on login', () => {
    const before = Date.now();
    service.login('jane', 'pw', 'associate').subscribe();
    httpMock.expectOne('/api/auth/login').flush({ token: tokenWithLifetime(900), associateId: 'a', role: 'ASSOCIATE', mustChangePassword: false });

    const deadline = service.sessionDeadline('associate')!;
    expect(deadline).toBeGreaterThanOrEqual(before + 900_000);
    expect(deadline).toBeLessThanOrEqual(Date.now() + 900_000);
    expect(service.sessionLifetimeMs('associate')).toBe(900_000);
  });

  it('treats a token as signed in by the browser-clock deadline even when the PC clock is far ahead', () => {
    // Token issued by a server whose clock is 30 minutes behind this browser: exp is already in
    // the browser's past, but the session has a full 15 minutes left.
    const iat = Math.floor(Date.now() / 1000) - 1800;
    const b64 = (o: object) => btoa(JSON.stringify(o)).replace(/=+$/, '');
    const token = `${b64({ alg: 'HS256' })}.${b64({ sub: 'a', role: 'ASSOCIATE', iat, exp: iat + 900 })}.sig`;
    service.login('jane', 'pw', 'associate').subscribe();
    httpMock.expectOne('/api/auth/login').flush({ token, associateId: 'a', role: 'ASSOCIATE', mustChangePassword: false });

    expect(service.isAuthenticated('associate')).toBeTrue();
  });

  it('refresh() replaces the token and pushes the deadline out, in the same storage slot', () => {
    localStorage.setItem('plotchain.auth.admin.token', tokenWithLifetime(900));
    localStorage.setItem('plotchain.auth.admin.expiresAt', String(Date.now() + 1000));
    const renewed = tokenWithLifetime(900, { role: 'ADMIN' });

    service.refresh('admin').subscribe();
    const req = httpMock.expectOne('/api/auth/refresh');
    expect(req.request.method).toBe('POST');
    req.flush({ token: renewed });

    expect(localStorage.getItem('plotchain.auth.admin.token')).toBe(renewed);
    expect(service.sessionDeadline('admin')!).toBeGreaterThan(Date.now() + 890_000);
  });

  it('refresh() in an impersonation tab writes to sessionStorage, leaving the real login alone', () => {
    const real = tokenWithLifetime(900);
    localStorage.setItem('plotchain.auth.token', real);
    sessionStorage.setItem('plotchain.auth.token', tokenWithLifetime(900));
    sessionStorage.setItem('plotchain.auth.impersonating', 'Jane');
    const renewed = tokenWithLifetime(900, { impersonatedBy: 'admin-1' });

    service.refresh('associate').subscribe();
    httpMock.expectOne('/api/auth/refresh').flush({ token: renewed });

    expect(sessionStorage.getItem('plotchain.auth.token')).toBe(renewed);
    expect(localStorage.getItem('plotchain.auth.token')).toBe(real);
  });

  it('logout() clears the session deadline', () => {
    localStorage.setItem('plotchain.auth.token', tokenWithLifetime(900));
    localStorage.setItem('plotchain.auth.expiresAt', String(Date.now() + 900_000));
    service.logout('associate');
    expect(localStorage.getItem('plotchain.auth.expiresAt')).toBeNull();
    expect(service.sessionDeadline('associate')).toBeNull();
  });

  it('reports not authenticated when no token is stored', () => {
    expect(service.isAuthenticated()).toBeFalse();
  });

  it('reports no stored role when none has been set', () => {
    expect(service.getRole()).toBeNull();
  });

  it('clears the token and role on logout', () => {
    localStorage.setItem('plotchain.auth.token', 'some-token');
    localStorage.setItem('plotchain.auth.role', 'ADMIN');
    service.logout();
    expect(service.getToken()).toBeNull();
    expect(service.getRole()).toBeNull();
  });

  it('changes the password and clears the mustChangePassword flag', () => {
    localStorage.setItem('plotchain.auth.mustChangePassword', 'true');

    service.changePassword('Temp1234!', 'NewPassword123!').subscribe();

    const req = httpMock.expectOne('/api/associates/me/password');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ currentPassword: 'Temp1234!', newPassword: 'NewPassword123!' });
    req.flush(null);

    expect(localStorage.getItem('plotchain.auth.mustChangePassword')).toBe('false');
    expect(service.mustChangePassword()).toBeFalse();
  });

  it('reports not authenticated when the stored token has expired', () => {
    localStorage.setItem('plotchain.auth.token', tokenExpiringAt(-60));
    expect(service.isAuthenticated()).toBeFalse();
  });

  it('reports authenticated when the stored token is still valid', () => {
    localStorage.setItem('plotchain.auth.token', tokenExpiringAt(3600));
    expect(service.isAuthenticated()).toBeTrue();
  });

  describe('realms', () => {
    const adminLogin = { token: 'admin-token', associateId: 'x', role: 'ADMIN', mustChangePassword: false } as LoginResponse;
    const assocLogin = { token: 'assoc-token', associateId: 'y', role: 'ASSOCIATE', mustChangePassword: false } as LoginResponse;

    function login(realm: 'admin' | 'associate', response: LoginResponse) {
      let error: unknown;
      service.login('u', 'p', realm).subscribe({ error: e => (error = e) });
      httpMock.expectOne('/api/auth/login').flush(response);
      return error;
    }

    it('keeps admin and associate sessions side by side', () => {
      login('admin', adminLogin);
      login('associate', assocLogin);
      expect(service.getToken('admin')).toBe('admin-token');
      expect(service.getToken('associate')).toBe('assoc-token');
      expect(service.getRole('admin')).toBe('ADMIN');
      expect(service.getRole('associate')).toBe('ASSOCIATE');
    });

    it('logging out of one realm leaves the other signed in', () => {
      login('admin', adminLogin);
      login('associate', assocLogin);
      service.logout('admin');
      expect(service.getToken('admin')).toBeNull();
      expect(service.getToken('associate')).toBe('assoc-token');
    });

    it('rejects an admin account on the associate login without storing anything', () => {
      expect(login('associate', adminLogin)).toBeTruthy();
      expect(localStorage.length).toBe(0);
    });

    it('rejects an associate account on the admin login without storing anything', () => {
      expect(login('admin', assocLogin)).toBeTruthy();
      expect(localStorage.length).toBe(0);
    });

    it('picks the realm from the URL prefix', () => {
      const router = TestBed.inject(Router);
      spyOnProperty(router, 'url').and.returnValue('/admin/settings/news');
      (router as { navigated: boolean }).navigated = true;
      expect(service.currentRealm()).toBe('admin');
    });

    it('treats other URLs as the associate realm', () => {
      const router = TestBed.inject(Router);
      spyOnProperty(router, 'url').and.returnValue('/dashboard');
      (router as { navigated: boolean }).navigated = true;
      expect(service.currentRealm()).toBe('associate');
    });
  });

  describe('impersonation', () => {
    function startImpersonation(id: string, name: string, token: string, target: Window = window) {
      service.impersonate(id, name, target).subscribe();
      const req = httpMock.expectOne(`/api/admin/associates/${id}/impersonate`);
      expect(req.request.method).toBe('POST');
      req.flush({ token, associateId: id, role: 'ASSOCIATE', mustChangePassword: false } as LoginResponse);
    }

    beforeEach(() => {
      localStorage.setItem('plotchain.auth.admin.token', 'admin-token');
      localStorage.setItem('plotchain.auth.admin.role', 'ADMIN');
    });

    it('writes the associate session and leaves the admin session untouched', () => {
      startImpersonation('a-1', 'Jane Doe', 'imp-token');
      expect(service.getToken('associate')).toBe('imp-token');
      expect(service.getRole('associate')).toBe('ASSOCIATE');
      expect(service.getToken('admin')).toBe('admin-token');
      expect(service.getRole('admin')).toBe('ADMIN');
      expect(service.getImpersonatedName()).toBe('Jane Doe');
      expect(service.isImpersonating()).toBeTrue();
    });

    it('exitImpersonation clears only the associate session', () => {
      startImpersonation('a-1', 'Jane Doe', 'imp-token');
      service.exitImpersonation();
      expect(service.getToken('associate')).toBeNull();
      expect(service.getImpersonatedName()).toBeNull();
      expect(service.getToken('admin')).toBe('admin-token');
    });

    it('a staged handoff is claimed once by a tab with no impersonation, never the admin session', () => {
      startImpersonation('a-1', 'Jane Doe', 'imp-token');
      service.stageImpersonationHandoff();
      sessionStorage.clear(); // simulate the fresh new tab
      expect(service.getToken('associate')).toBeNull();
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({ imports: [HttpClientTestingModule, RouterTestingModule] });
      const fresh = TestBed.inject(AuthService);
      expect(fresh.getToken('associate')).toBe('imp-token');
      expect(fresh.getImpersonatedName()).toBe('Jane Doe');
      expect(sessionStorage.getItem('plotchain.auth.admin.token')).toBeNull();
      expect(localStorage.getItem('plotchain.auth.impersonationHandoff')).toBeNull();
    });

    it('stageImpersonationHandoff does nothing when this tab is not impersonating', () => {
      service.stageImpersonationHandoff();
      expect(localStorage.getItem('plotchain.auth.impersonationHandoff')).toBeNull();
    });

    it('keeps a separate session per target tab and leaves a real associate login alone', () => {
      localStorage.setItem('plotchain.auth.token', 'real-token');
      const tabA = { sessionStorage: window.sessionStorage } as Window;
      const store = new Map<string, string>();
      const tabB = { sessionStorage: {
        getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v)
      } } as unknown as Window;
      startImpersonation('a-1', 'Jane Doe', 'token-a', tabA);
      startImpersonation('a-2', 'John Roe', 'token-b', tabB);
      expect(sessionStorage.getItem('plotchain.auth.token')).toBe('token-a');
      expect(store.get('plotchain.auth.token')).toBe('token-b');
      expect(localStorage.getItem('plotchain.auth.token')).toBe('real-token');
    });

    it('exitImpersonation leaves a real associate login in localStorage signed in', () => {
      localStorage.setItem('plotchain.auth.token', 'real-token');
      startImpersonation('a-1', 'Jane Doe', 'imp-token');
      service.exitImpersonation();
      expect(service.getToken('associate')).toBe('real-token');
    });

    it('a normal associate login clears a leftover impersonation flag', () => {
      startImpersonation('a-1', 'Jane Doe', 'imp-token');
      service.login('u', 'p', 'associate').subscribe();
      httpMock.expectOne('/api/auth/login').flush({ token: 'new-token', associateId: 'x', role: 'ASSOCIATE', mustChangePassword: false } as LoginResponse);
      expect(service.isImpersonating()).toBeFalse();
      expect(service.getToken('associate')).toBe('new-token');
    });
  });

  it('reports not authenticated when the stored token is malformed', () => {
    localStorage.setItem('plotchain.auth.token', 'not-a-jwt');
    expect(service.isAuthenticated()).toBeFalse();
  });
});
