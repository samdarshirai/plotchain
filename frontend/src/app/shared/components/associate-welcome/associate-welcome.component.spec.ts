import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TranslateModule } from '@ngx-translate/core';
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

  it('shows the saved photo in place of the initial, and has no upload button of its own', () => {
    const fixture = create({ photoUrl: 'blob:photo' });
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector<HTMLImageElement>('img.associate-welcome__photo')!.src).toBe('blob:photo');
    expect(el.querySelector('.associate-welcome__initial')).toBeNull();
    expect(el.querySelector('input[type=file]')).toBeNull();
  });

  it('keeps the initial and says so when the photo was not saved', () => {
    const fixture = create({ photoFailed: true });
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.associate-welcome__initial')).not.toBeNull();
    expect(el.querySelector('.associate-welcome__photo-error')!.textContent).toContain('epinRegister.join.photoFailed');
  });

  it('emits done from the done button', () => {
    const fixture = create({});
    let done = false;
    fixture.componentInstance.done.subscribe(() => (done = true));
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.associate-welcome__done')!.click();
    expect(done).toBeTrue();
  });
});
