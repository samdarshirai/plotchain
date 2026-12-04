import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { AvatarComponent } from './avatar.component';
import { AvatarPhotoService } from '../../services/avatar-photo.service';

describe('AvatarComponent', () => {
  let photos: jasmine.SpyObj<AvatarPhotoService>;

  function render(inputs: Record<string, unknown>): HTMLElement {
    const fixture = TestBed.createComponent(AvatarComponent);
    Object.entries(inputs).forEach(([k, v]) => fixture.componentRef.setInput(k, v));
    fixture.detectChanges();
    return fixture.nativeElement;
  }

  beforeEach(() => {
    photos = jasmine.createSpyObj('AvatarPhotoService', ['get']);
    photos.get.and.returnValue(of(null));
    TestBed.configureTestingModule({ providers: [{ provide: AvatarPhotoService, useValue: photos }] });
  });

  it('shows the photo when one exists', () => {
    photos.get.and.returnValue(of('blob:p'));
    const el = render({ name: 'Ravi Kumar', associateId: 'a1', scope: 'admin' });
    expect(el.querySelector('img')!.getAttribute('src')).toBe('blob:p');
    expect(photos.get).toHaveBeenCalledWith('admin', 'a1');
  });

  it('falls back to two-letter initials', () => {
    expect(render({ name: 'ravi kumar singh' }).textContent!.trim()).toBe('RK');
  });

  it('honours letters=1', () => {
    expect(render({ name: 'Ravi Kumar', letters: 1 }).textContent!.trim()).toBe('R');
  });

  it('skips the request when hasPhoto is false', () => {
    render({ name: 'Ravi', associateId: 'a1', scope: 'downline', hasPhoto: false });
    expect(photos.get).not.toHaveBeenCalled();
  });

  it('framed: draws its own circle with initials kept out of the text content', () => {
    const el = render({ name: 'Ravi Kumar', framed: true, size: 24, associateId: 'a1', scope: 'admin' });
    const circle = el.querySelector('.avatar') as HTMLElement;
    expect(circle.getAttribute('data-initials')).toBe('RK');
    expect(el.textContent!.trim()).toBe('');
  });
});
