import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, catchError, map, of, shareReplay } from 'rxjs';
import { AvatarCache } from './avatar-cache';

// 'me'       -> the signed-in associate (also an impersonated session)
// 'admin'    -> any associate, from an admin screen
// 'downline' -> a member of the signed-in associate's downline (server-guarded)
export type AvatarScope = 'me' | 'admin' | 'downline';

// The photo GETs need the Bearer token and are `no-store`, so a bare <img src> can't work and the
// browser won't cache them. Fetch as a blob once per associate, keep the object URL, and share it
// with every avatar on screen. A missing photo (404) or any failure resolves to null (initials).
@Injectable({ providedIn: 'root' })
export class AvatarPhotoService {
  private http = inject(HttpClient);
  private cache = inject(AvatarCache);

  static key(scope: AvatarScope, id?: string | null): string {
    return scope === 'me' ? 'me' : `${scope}:${id}`;
  }

  get(scope: AvatarScope, id?: string | null): Observable<string | null> {
    if (scope !== 'me' && !id) return of(null);
    const key = AvatarPhotoService.key(scope, id);
    let photo$ = this.cache.entries.get(key);
    if (!photo$) {
      const url = scope === 'me' ? '/api/associates/me/photo'
        : scope === 'admin' ? `/api/admin/tree/${id}/photo`
        : `/api/associates/me/tree/${id}/photo`;
      photo$ = this.http.get(url, { responseType: 'blob' }).pipe(
        map(blob => {
          const objectUrl = URL.createObjectURL(blob);
          this.cache.urls.add(objectUrl);
          return objectUrl;
        }),
        catchError(() => of(null)),
        shareReplay(1)
      );
      this.cache.entries.set(key, photo$);
    }
    return photo$;
  }

  /** After a photo is removed: known to be gone, so avatars switch to initials without a refetch. */
  remove(scope: AvatarScope, id?: string | null): void {
    this.cache.entries.set(AvatarPhotoService.key(scope, id), of(null));
    this.cache.changed.next(AvatarPhotoService.key(scope, id));
  }

  /** Call after a photo is uploaded or removed so every avatar for that associate reloads. */
  invalidate(scope: AvatarScope, id?: string | null): void {
    // An associate's photo is cached under every scope; drop all of them.
    const suffix = id ? `:${id}` : '';
    if (scope === 'me') this.cache.entries.delete('me');
    for (const s of ['admin', 'downline'] as const) {
      if (id) this.cache.entries.delete(`${s}${suffix}`);
    }
    this.cache.changed.next(AvatarPhotoService.key(scope, id));
    if (id) {
      for (const s of ['admin', 'downline'] as const) this.cache.changed.next(`${s}:${id}`);
    }
  }
}
