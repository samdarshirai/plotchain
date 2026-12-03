import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TranslateModule } from '@ngx-translate/core';
import { Subject, of, throwError } from 'rxjs';
import { AssociateWelcomeComponent } from './associate-welcome.component';

describe('AssociateWelcomeComponent', () => {
  function create(inputs: Record<string, unknown>) {
    TestBed.configureTestingModule({
      imports: [AssociateWelcomeComponent, TranslateModule.forRoot()],
      providers: [provideHttpClient(), provideHttpClientTesting()]
    });
    const fixture = TestBed.createComponent(AssociateWelcomeComponent);
    Object.entries({ userId: 'VP00009', name: 'New Person', temporaryPassword: 'tmp-pass', transactionPassword: 'txn-pass', ...inputs })
      .forEach(([k, v]) => fixture.componentRef.setInput(k, v));
    fixture.detectChanges();
    return fixture;
  }

  const jpeg = () => new File([new Uint8Array([1, 2])], 'p.jpg', { type: 'image/jpeg' });

  it('greets by first name, shows the three credentials and shares them on WhatsApp to the new mobile', () => {
    const fixture = create({ phone: '9876543210' });
    const c = fixture.componentInstance;
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.associate-welcome__dear')!.textContent).toContain('New,');
    expect(el.querySelector('.associate-welcome__initial')!.textContent).toBe('N');
    expect(Array.from(el.querySelectorAll('.associate-welcome__cred dd')).map(d => d.textContent!.trim()))
      .toEqual(['VP00009', 'tmp-pass', 'txn-pass']);
    expect(el.querySelectorAll('.associate-welcome__copy').length).toBe(3);
    const open = spyOn(window, 'open');
    c.shareWhatsApp();
    expect(open.calls.mostRecent().args[0]).toMatch(/^https:\/\/wa\.me\/919876543210\?text=/);
  });

  it('has no photo slot when the host passes no upload', () => {
    const fixture = create({});
    expect((fixture.nativeElement as HTMLElement).querySelector('.associate-welcome__photo-btn')).toBeNull();
  });

  it('shows the photo in place of the initial once the upload is saved', () => {
    const saved = new Subject<void>();
    const upload = jasmine.createSpy('upload').and.returnValue(saved);
    const fixture = create({ uploadPhoto: upload });
    const c = fixture.componentInstance;
    const file = jpeg();

    c.savePhoto(file);
    expect(upload).toHaveBeenCalledWith(file);
    expect(c.photoBusy).toBeTrue();
    expect(c.photoUrl).toBeNull();

    saved.next(); saved.complete();
    fixture.detectChanges();
    expect(c.photoBusy).toBeFalse();
    expect((fixture.nativeElement as HTMLElement).querySelector('img.associate-welcome__photo')).not.toBeNull();
  });

  it('refuses a non-image or oversize file without calling the server', () => {
    const upload = jasmine.createSpy('upload').and.returnValue(of(undefined));
    const fixture = create({ uploadPhoto: upload });
    const c = fixture.componentInstance;

    c.savePhoto(new File(['x'], 'a.pdf', { type: 'application/pdf' }));
    c.savePhoto(new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'big.jpg', { type: 'image/jpeg' }));
    expect(upload).not.toHaveBeenCalled();
    expect(c.photoError).toBe('epinRegister.join.photoInvalid');
  });

  it('keeps the initial and says so when the server rejects the photo', () => {
    const fixture = create({ uploadPhoto: () => throwError(() => new Error('409')) });
    const c = fixture.componentInstance;
    c.savePhoto(jpeg());
    expect(c.photoUrl).toBeNull();
    expect(c.photoError).toBe('epinRegister.join.photoFailed');
  });

  it('emits done from the done button', () => {
    const fixture = create({});
    let done = false;
    fixture.componentInstance.done.subscribe(() => (done = true));
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.associate-welcome__done')!.click();
    expect(done).toBeTrue();
  });
});
