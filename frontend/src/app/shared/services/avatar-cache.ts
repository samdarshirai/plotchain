import { Injectable } from '@angular/core';
import { Observable, Subject } from 'rxjs';

// Photo object URLs by key ('me' | 'admin:<id>' | 'downline:<id>'). Kept apart from
// AvatarPhotoService (which needs HttpClient) so AuthService can clear it on login/logout
// without a DI cycle through the auth interceptor.
@Injectable({ providedIn: 'root' })
export class AvatarCache {
  readonly entries = new Map<string, Observable<string | null>>();
  readonly urls = new Set<string>();
  /** Emits the key whose photo just changed (upload/remove) so mounted avatars reload. */
  readonly changed = new Subject<string>();

  clear(): void {
    this.entries.clear();
    this.urls.forEach(u => URL.revokeObjectURL(u));
    this.urls.clear();
  }
}
