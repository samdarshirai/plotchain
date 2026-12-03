import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { of } from 'rxjs';
import { TreeNodeCardComponent } from './tree-node-card.component';
import { TreeNode } from '../../../admin/models/tree-node.model';
import { BrandingBootstrapService } from '../../../core/theme/branding-bootstrap.service';

describe('TreeNodeCardComponent', () => {
  let fixture: ComponentFixture<TreeNodeCardComponent>;
  const node: TreeNode = {
    id: 'a1', userId: 'VSA521550', name: 'Priyanka', designation: 'Silver Director', kycStatus: 'VERIFIED', position: null,
    leftLegVolume: 0, rightLegVolume: 0, totalLeftBusiness: 1000, totalRightBusiness: 3000,
    skewedLegsFlag: false, stagnantFlag: false, plotBuyer: false, children: []
  };

  function render(n: TreeNode, loader: ((id: string) => any) | null = null): HTMLElement {
    fixture = TestBed.createComponent(TreeNodeCardComponent);
    fixture.componentRef.setInput('node', n);
    fixture.componentRef.setInput('photoLoader', loader);
    fixture.detectChanges();
    return fixture.nativeElement;
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TreeNodeCardComponent, TranslateModule.forRoot()],
      providers: [{ provide: BrandingBootstrapService, useValue: { getLast: () => ({ displayName: 'Viraj Acres' }) } }]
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

  it('shows the R chip only for a Red associate (flag absent on My Tree means no chip)', () => {
    expect(render({ ...node, red: true }).querySelector('.tree-card__red')!.textContent).toContain('R');
    expect(render({ ...node, red: false }).querySelector('.tree-card__red')).toBeNull();
    expect(render({ ...node }).querySelector('.tree-card__red')).toBeNull();
  });

  it('falls back to the initial when there is no photo, without calling the loader', () => {
    const loader = jasmine.createSpy('loader');
    const el = render({ ...node, hasPhoto: false }, loader);
    expect(el.querySelector('.tree-card__photo img')).toBeNull();
    expect(el.querySelector('.tree-card__photo')!.textContent).toContain('P');
    expect(loader).not.toHaveBeenCalled();
  });

  it('loads and shows the photo when the associate has one', () => {
    const loader = jasmine.createSpy('loader').and.returnValue(of(new Blob(['x'], { type: 'image/png' })));
    const el = render({ ...node, hasPhoto: true }, loader);
    fixture.detectChanges();
    expect(loader).toHaveBeenCalledWith('a1');
    expect(el.querySelector('.tree-card__photo img')!.getAttribute('src')).toMatch(/^blob:/);
  });
});
