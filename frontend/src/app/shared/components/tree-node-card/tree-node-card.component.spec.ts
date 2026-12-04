import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { of } from 'rxjs';
import { TreeNodeCardComponent } from './tree-node-card.component';
import { TreeNode } from '../../../admin/models/tree-node.model';
import { AvatarPhotoService } from '../../services/avatar-photo.service';
import { BrandingBootstrapService } from '../../../core/theme/branding-bootstrap.service';

describe('TreeNodeCardComponent', () => {
  let fixture: ComponentFixture<TreeNodeCardComponent>;
  const node: TreeNode = {
    id: 'a1', userId: 'VSA521550', name: 'Priyanka', designation: 'Silver Director', kycStatus: 'VERIFIED', position: null,
    leftLegVolume: 0, rightLegVolume: 0, totalLeftBusiness: 1000, totalRightBusiness: 3000,
    skewedLegsFlag: false, stagnantFlag: false, plotBuyer: false, children: []
  };

  let photos: jasmine.SpyObj<AvatarPhotoService>;

  function render(n: TreeNode): HTMLElement {
    fixture = TestBed.createComponent(TreeNodeCardComponent);
    fixture.componentRef.setInput('node', n);
    fixture.detectChanges();
    return fixture.nativeElement;
  }

  beforeEach(async () => {
    photos = jasmine.createSpyObj('AvatarPhotoService', ['get']);
    photos.get.and.returnValue(of(null));
    await TestBed.configureTestingModule({
      imports: [TreeNodeCardComponent, TranslateModule.forRoot()],
      providers: [{ provide: AvatarPhotoService, useValue: photos }, { provide: BrandingBootstrapService, useValue: { getLast: () => ({ displayName: 'Viraj Acres' }) } }]
    }).compileComponents();
  });

  it('shows company band, ID, name, split bar and the designation footer', () => {
    const el = render(node);
    expect(el.querySelector('.tree-card__band')!.textContent).toContain('Viraj Acres');
    expect(el.querySelector('.tree-card__id')!.textContent).toContain('VSA521550');
    expect(el.querySelector('.tree-card__name')!.textContent).toContain('Priyanka');
    expect((el.querySelector('.tree-card__bar-fill') as HTMLElement).style.width).toBe('25%');
    expect(el.querySelector('.tree-card__designation')!.textContent).toContain('Silver Director');
    expect(el.querySelector('.tree-card__kyc--verified')).not.toBeNull();
    expect(el.querySelector('.tree-card__buyer')).toBeNull();
  });

  it('splits the bar evenly when both legs are zero', () => {
    const el = render({ ...node, totalLeftBusiness: 0, totalRightBusiness: 0 });
    expect((el.querySelector('.tree-card__bar-fill') as HTMLElement).style.width).toBe('50%');
  });

  it('shows the P badge for a plot buyer', () => {
    expect(render({ ...node, plotBuyer: true }).querySelector('.tree-card__buyer')!.textContent).toContain('P');
  });

  it('falls back to the initial when there is no photo, without requesting it', () => {
    const el = render({ ...node, hasPhoto: false });
    expect(el.querySelector('.tree-card__photo img')).toBeNull();
    expect(el.querySelector('.tree-card__photo')!.textContent).toContain('P');
    expect(photos.get).not.toHaveBeenCalled();
  });

  it('loads and shows the photo when the associate has one', () => {
    photos.get.and.returnValue(of('blob:photo'));
    const el = render({ ...node, hasPhoto: true });
    fixture.detectChanges();
    expect(photos.get).toHaveBeenCalledWith('downline', 'a1');
    expect(el.querySelector('.tree-card__photo img')!.getAttribute('src')).toBe('blob:photo');
  });
});
