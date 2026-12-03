import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { AssociateProfileFormComponent } from './associate-profile-form.component';

describe('AssociateProfileFormComponent lockedFields', () => {
  function create(lockedFields: string[]) {
    TestBed.configureTestingModule({ imports: [AssociateProfileFormComponent, TranslateModule.forRoot()] });
    const fixture = TestBed.createComponent(AssociateProfileFormComponent);
    fixture.componentInstance.lockedFields = lockedFields;
    fixture.detectChanges();
    return fixture.componentInstance;
  }

  it('disables only the locked controls and still reports their values', () => {
    const c = create(['name', 'panNumber']);
    c.form.patchValue({ name: 'Jane', panNumber: 'ABCDE1234F', phone: '9876543210' });
    expect(c.form.controls.name.disabled).toBeTrue();
    expect(c.form.controls.panNumber.disabled).toBeTrue();
    expect(c.form.controls.phone.enabled).toBeTrue();
    expect(c.form.getRawValue().name).toBe('Jane');
  });

  it('locks nothing by default', () => {
    const c = create([]);
    expect(c.form.controls.name.enabled).toBeTrue();
  });
});

describe('AssociateProfileFormComponent placement', () => {
  const a = (userId: string, freeLegs: string[]) =>
    ({ id: 'id-' + userId, userId, name: userId, role: 'ASSOCIATE', status: 'ACTIVE', hasFreeSlot: !!freeLegs.length, hasEpin: false, freeLegs } as const);

  function create() {
    TestBed.configureTestingModule({ imports: [AssociateProfileFormComponent, TranslateModule.forRoot()] });
    const fixture = TestBed.createComponent(AssociateProfileFormComponent);
    const c = fixture.componentInstance;
    c.placementAssociates = [a('VP1', ['L']), a('VP2', ['L', 'R']), a('VP3', [])] as never;
    fixture.detectChanges();
    return c;
  }

  it('offers only associates with a free leg; placement optional, position required', () => {
    const c = create();
    expect(c.placementOptions.map(o => o.userId)).toEqual(['VP1', 'VP2']);
    expect(c.form.controls.placementUserId.hasError('required')).toBeFalse();
    expect(c.form.controls.position.hasError('required')).toBeTrue();
  });

  it('auto-fills the single free leg and lets the admin pick when both are free', () => {
    const c = create();
    c.onPlacement(c.placementOptions[0]);
    expect(c.form.controls.position.value).toBe('L');
    expect(c.legAllowed('R')).toBeFalse();
    c.onPlacement(c.placementOptions[1]);
    expect(c.form.controls.position.value).toBe('');
    expect(c.legAllowed('R')).toBeTrue();
  });
});

describe('AssociateProfileFormComponent photo', () => {
  function create(showPhoto: boolean) {
    TestBed.configureTestingModule({ imports: [AssociateProfileFormComponent, TranslateModule.forRoot()] });
    const fixture = TestBed.createComponent(AssociateProfileFormComponent);
    fixture.componentRef.setInput('showPhoto', showPhoto);
    fixture.detectChanges();
    return fixture;
  }
  const valid = { sponsorUserId: 'VP00002', position: 'L', name: 'New Person', panNumber: 'ABCDE1234F', aadhaarNumber: '123456789012', phone: '9876543210', state: 'Delhi', district: 'Central', address: 'Addr' };

  it('has no photo picker unless asked', () => {
    expect(create(false).nativeElement.querySelector('.associate-profile-form__photo')).toBeNull();
  });

  it('previews the picked photo, can remove it, and submits it with the profile', () => {
    const fixture = create(true);
    const c = fixture.componentInstance;
    let value: any = null;
    c.submitted.subscribe(v => (value = v));
    c.form.patchValue(valid);

    c.pickPhoto(new File([new Uint8Array([1])], 'p.jpg', { type: 'image/jpeg' }));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.associate-profile-form__photo-frame img')).not.toBeNull();
    c.clearPhoto();
    expect(c.photo).toBeNull();

    const file = new File([new Uint8Array([1])], 'q.png', { type: 'image/png' });
    c.pickPhoto(file);
    c.submit();
    expect(value.photo).toBe(file);
  });

  it('refuses a non-image or oversize file', () => {
    const c = create(true).componentInstance;
    c.pickPhoto(new File(['x'], 'a.pdf', { type: 'application/pdf' }));
    c.pickPhoto(new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'big.jpg', { type: 'image/jpeg' }));
    expect(c.photo).toBeNull();
    expect(c.photoError).toBe('epinRegister.join.photoInvalid');
  });
});
