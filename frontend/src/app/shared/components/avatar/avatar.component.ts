import { ChangeDetectorRef, Component, Input, OnChanges, OnDestroy, inject } from '@angular/core';
import { Subscription } from 'rxjs';
import { filter } from 'rxjs/operators';
import { AvatarCache } from '../../services/avatar-cache';
import { AvatarPhotoService, AvatarScope } from '../../services/avatar-photo.service';
import { initialsOf } from '../../utils/initials';

// A person's profile photo, or their initials when there is none. Two uses:
//  - inside an existing circle (identity bar, profile card, ...): the host keeps its own size, ring
//    and font; this fills it (`position: relative; overflow: hidden` on the wrapper) -- default;
//  - `framed`: draws its own `size`px circle, for table cells and lists.
// hasPhoto: true/false when the API said so (skips the request when false); omit it to just try.
@Component({
  selector: 'app-avatar',
  standalone: true,
  template: `
    @if (framed) {
      <!-- Initials come from data-initials via CSS ::before, so table exports (textContent) stay clean. -->
      <span class="avatar" [style.--avatar-size.px]="size" [attr.data-initials]="url ? null : initials" aria-hidden="true">
        @if (url) { <img class="avatar__img" [src]="url" alt="" /> }
      </span>
    } @else if (url) {
      <img class="avatar__img" [src]="url" alt="" />
    } @else {
      {{ initials }}
    }
  `,
  // display: contents so an unframed avatar adds no box of its own inside the host's circle.
  host: { style: 'display: contents' }
})
export class AvatarComponent implements OnChanges, OnDestroy {
  @Input() name: string | null | undefined = '';
  @Input() associateId: string | null | undefined = null;
  @Input() scope: AvatarScope = 'me';
  @Input() hasPhoto: boolean | null | undefined = undefined;
  @Input() letters = 2;
  @Input() framed = false;
  @Input() size = 28;

  url: string | null = null;
  private photos = inject(AvatarPhotoService);
  private cache = inject(AvatarCache);
  private cdr = inject(ChangeDetectorRef);
  private sub: Subscription | null = null;
  private changeSub: Subscription | null = null;

  get initials(): string {
    return initialsOf(this.name, this.letters);
  }

  ngOnChanges(): void {
    this.load();
    const key = AvatarPhotoService.key(this.scope, this.associateId);
    this.changeSub?.unsubscribe();
    this.changeSub = this.cache.changed.pipe(filter(k => k === key)).subscribe(() => this.load());
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
    this.changeSub?.unsubscribe();
  }

  private load(): void {
    this.sub?.unsubscribe();
    if (this.hasPhoto === false) {
      this.url = null;
      return;
    }
    this.sub = this.photos.get(this.scope, this.associateId).subscribe(u => {
      this.url = u;
      this.cdr.markForCheck();
    });
  }
}
