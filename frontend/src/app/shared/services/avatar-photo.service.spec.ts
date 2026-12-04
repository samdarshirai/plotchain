import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AvatarCache } from './avatar-cache';
import { AvatarPhotoService } from './avatar-photo.service';

describe('AvatarPhotoService', () => {
  let service: AvatarPhotoService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(AvatarPhotoService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('fetches a photo once and shares the object URL between callers', () => {
    const urls: (string | null)[] = [];
    service.get('admin', 'a1').subscribe(u => urls.push(u));
    service.get('admin', 'a1').subscribe(u => urls.push(u));
    http.expectOne('/api/admin/tree/a1/photo').flush(new Blob(['x'], { type: 'image/jpeg' }));
    expect(urls.length).toBe(2);
    expect(urls[0]).toMatch(/^blob:/);
    expect(urls[1]).toBe(urls[0]);
  });

  it('uses the right endpoint per scope', () => {
    service.get('me').subscribe();
    service.get('downline', 'd1').subscribe();
    http.expectOne('/api/associates/me/photo').flush(new Blob(['x']));
    http.expectOne('/api/associates/me/tree/d1/photo').flush(new Blob(['x']));
  });

  it('resolves to null (initials) on 404, and caches that too', () => {
    const urls: (string | null)[] = [];
    service.get('me').subscribe(u => urls.push(u));
    http.expectOne('/api/associates/me/photo').flush(null, { status: 404, statusText: 'Not Found' });
    service.get('me').subscribe(u => urls.push(u));
    expect(urls).toEqual([null, null]);
  });

  it('does not request anything without an id for non-self scopes', () => {
    let result: string | null | undefined;
    service.get('admin', null).subscribe(u => (result = u));
    expect(result).toBeNull();
  });

  it('refetches after invalidate and announces the change', () => {
    const changed: string[] = [];
    TestBed.inject(AvatarCache).changed.subscribe(k => changed.push(k));
    service.get('admin', 'a1').subscribe();
    http.expectOne('/api/admin/tree/a1/photo').flush(new Blob(['x']));
    service.invalidate('admin', 'a1');
    service.get('admin', 'a1').subscribe();
    http.expectOne('/api/admin/tree/a1/photo').flush(new Blob(['y']));
    expect(changed).toContain('admin:a1');
  });

  it('remove() makes avatars fall back to initials without a request', () => {
    let result: string | null | undefined = 'x';
    service.remove('me');
    service.get('me').subscribe(u => (result = u));
    expect(result).toBeNull();
  });

  it('clear() drops cached photos so the next user never sees the previous one', () => {
    service.get('me').subscribe();
    http.expectOne('/api/associates/me/photo').flush(new Blob(['x']));
    TestBed.inject(AvatarCache).clear();
    service.get('me').subscribe();
    http.expectOne('/api/associates/me/photo').flush(new Blob(['x']));
  });
});
