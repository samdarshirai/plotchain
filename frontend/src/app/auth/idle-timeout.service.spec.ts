import { TestBed, fakeAsync, tick, discardPeriodicTasks } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { Router } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { AuthService } from './auth.service';
import { IdleTimeoutService } from './idle-timeout.service';

const MIN = 60_000;

describe('IdleTimeoutService', () => {
  let service: IdleTimeoutService;
  let auth: AuthService;
  let httpMock: HttpTestingController;
  let router: Router;
  let now: number;

  function token(role = 'ASSOCIATE', lifetimeSeconds = 900): string {
    const iat = Math.floor(now / 1000);
    const b64 = (o: object) => btoa(JSON.stringify(o)).replace(/=+$/, '');
    return `${b64({ alg: 'HS256' })}.${b64({ sub: 'a', role, iat, exp: iat + lifetimeSeconds })}.sig`;
  }

  // Signs the realm in with a 15-minute session that started `ageMs` ago.
  function signIn(realm: 'admin' | 'associate', ageMs = 0, storage: Storage = localStorage): void {
    const prefix = realm === 'admin' ? 'plotchain.auth.admin.' : 'plotchain.auth.';
    storage.setItem(prefix + 'token', token(realm === 'admin' ? 'ADMIN' : 'ASSOCIATE'));
    storage.setItem(prefix + 'expiresAt', String(now - ageMs + 15 * MIN));
  }

  function advance(ms: number): void {
    now += ms;
    tick(ms);
  }

  function setUrl(url: string): void {
    spyOnProperty(router, 'url', 'get').and.returnValue(url);
    spyOn(auth, 'currentRealm').and.returnValue(url.startsWith('/admin') ? 'admin' : 'associate');
  }

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    now = Date.now();
    spyOn(Date, 'now').and.callFake(() => now);
    TestBed.configureTestingModule({ imports: [HttpClientTestingModule, RouterTestingModule] });
    service = TestBed.inject(IdleTimeoutService);
    auth = TestBed.inject(AuthService);
    httpMock = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    spyOn(router, 'navigate').and.resolveTo(true);
  });

  afterEach(() => {
    service.ngOnDestroy();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('renews the token on start (page load counts as activity)', fakeAsync(() => {
    signIn('associate', 5 * MIN);
    setUrl('/dashboard');
    service.start();
    httpMock.expectOne('/api/auth/refresh').flush({ token: token() });
    expect(auth.sessionDeadline('associate')).toBe(now + 15 * MIN);
    discardPeriodicTasks();
  }));

  it('shows the warning one minute before the deadline and logs out at 15 minutes with reason=idle', fakeAsync(() => {
    signIn('associate');
    setUrl('/dashboard');
    service.start();
    httpMock.expectOne('/api/auth/refresh').flush({ token: token() });

    advance(13 * MIN + 59_000);
    expect(service.warningSeconds$.value).toBeNull();
    advance(2000);
    expect(service.warningSeconds$.value).toBe(59);

    advance(59_000);
    expect(router.navigate).toHaveBeenCalledWith(['/login'], { queryParams: { reason: 'idle' } });
    expect(auth.getToken('associate')).toBeNull();
    expect(service.warningSeconds$.value).toBeNull();
    discardPeriodicTasks();
  }));

  it('sends admins to the admin login', fakeAsync(() => {
    signIn('admin', 15 * MIN - 500);
    setUrl('/admin/dashboard');
    service.start(); // too close to the deadline for anything but a refresh; let it fail
    httpMock.expectOne('/api/auth/refresh').flush({}, { status: 401, statusText: 'Unauthorized' });
    advance(1000);
    expect(router.navigate).toHaveBeenCalledWith(['/admin/login'], { queryParams: { reason: 'idle' } });
    expect(auth.getToken('admin')).toBeNull();
    discardPeriodicTasks();
  }));

  it('activity renews the token (at most once a minute) and keeps the session alive', fakeAsync(() => {
    signIn('associate');
    setUrl('/dashboard');
    service.start();
    httpMock.expectOne('/api/auth/refresh').flush({ token: token() });

    advance(30_000);
    window.dispatchEvent(new Event('mousemove'));
    httpMock.expectNone('/api/auth/refresh'); // token is only 30s old

    for (let i = 0; i < 20; i++) {
      advance(MIN);
      window.dispatchEvent(new Event('keydown'));
      httpMock.expectOne('/api/auth/refresh').flush({ token: token() });
    }
    expect(router.navigate).not.toHaveBeenCalled();
    expect(service.warningSeconds$.value).toBeNull();
    discardPeriodicTasks();
  }));

  it('closes the warning when another tab renews the shared session', fakeAsync(() => {
    signIn('associate');
    setUrl('/dashboard');
    service.start();
    httpMock.expectOne('/api/auth/refresh').flush({ token: token() });
    advance(14 * MIN + 30_000);
    expect(service.warningSeconds$.value).not.toBeNull();

    // Another tab was used: it wrote a new token and deadline to localStorage.
    signIn('associate');
    window.dispatchEvent(new StorageEvent('storage'));
    expect(service.warningSeconds$.value).toBeNull();
    discardPeriodicTasks();
  }));

  it('"Stay logged in" renews the session and closes the warning', fakeAsync(() => {
    signIn('associate');
    setUrl('/dashboard');
    service.start();
    httpMock.expectOne('/api/auth/refresh').flush({ token: token() });
    advance(14 * MIN + 10_000);
    expect(service.warningSeconds$.value).not.toBeNull();

    service.stayLoggedIn();
    httpMock.expectOne('/api/auth/refresh').flush({ token: token() });
    expect(service.warningSeconds$.value).toBeNull();
    discardPeriodicTasks();
  }));

  it('"Log out now" logs out without the idle message', fakeAsync(() => {
    signIn('associate');
    setUrl('/dashboard');
    service.start();
    httpMock.expectOne('/api/auth/refresh').flush({ token: token() });
    service.logoutNow();
    expect(router.navigate).toHaveBeenCalledWith(['/login'], {});
    expect(auth.getToken('associate')).toBeNull();
    discardPeriodicTasks();
  }));

  it('does nothing on the login pages or when signed out', fakeAsync(() => {
    signIn('associate', 20 * MIN);
    setUrl('/login');
    service.start();
    advance(5000);
    httpMock.expectNone('/api/auth/refresh');
    expect(router.navigate).not.toHaveBeenCalled();
    discardPeriodicTasks();
  }));

  it('applies to impersonation tabs (sessionStorage) the same way', fakeAsync(() => {
    signIn('associate', 0, sessionStorage);
    sessionStorage.setItem('plotchain.auth.impersonating', 'Jane');
    setUrl('/dashboard');
    service.start();
    httpMock.expectOne('/api/auth/refresh').flush({ token: token() });
    expect(sessionStorage.getItem('plotchain.auth.expiresAt')).toBe(String(now + 15 * MIN));
    advance(15 * MIN);
    expect(router.navigate).toHaveBeenCalledWith(['/login'], { queryParams: { reason: 'idle' } });
    expect(sessionStorage.getItem('plotchain.auth.token')).toBeNull();
    discardPeriodicTasks();
  }));
});
