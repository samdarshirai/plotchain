import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TranslateModule } from '@ngx-translate/core';
import { AssociateWelcomeComponent } from './associate-welcome.component';

describe('AssociateWelcomeComponent', () => {
  function create(inputs: Record<string, string>) {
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

  it('shows the ID, name and the three credentials, and shares them on WhatsApp to the new mobile', () => {
    const fixture = create({ sponsor: 'SDI1', position: 'L', phone: '9876543210' });
    const c = fixture.componentInstance;
    const text = (fixture.nativeElement as HTMLElement).textContent!;
    expect(text).toContain('VP00009');
    expect(text).toContain('New Person');
    expect(text).toContain('SDI1');
    expect(c.firstName).toBe('New');
    expect(c.creds.map(x => x.value)).toEqual(['VP00009', 'tmp-pass', 'txn-pass']);
    const open = spyOn(window, 'open');
    c.shareWhatsApp();
    expect(open.calls.mostRecent().args[0]).toMatch(/^https:\/\/wa\.me\/919876543210\?text=/);
  });

  it('drops the facts row when there is no sponsor, side or pin (root user)', () => {
    const fixture = create({});
    expect((fixture.nativeElement as HTMLElement).querySelector('.associate-welcome__deed-facts')).toBeNull();
  });

  it('emits done from the done button', () => {
    const fixture = create({});
    let done = false;
    fixture.componentInstance.done.subscribe(() => (done = true));
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.associate-welcome__done')!.click();
    expect(done).toBeTrue();
  });
});
