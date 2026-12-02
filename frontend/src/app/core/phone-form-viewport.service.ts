import { Injectable, signal } from '@angular/core';

// True while a full-screen phone form (the admin "provision new associate" panel) is open on a
// scaled-desktop screen: AppComponent.updateViewport then switches to the real phone viewport.
@Injectable({ providedIn: 'root' })
export class PhoneFormViewportService {
  readonly open = signal(false);
}
