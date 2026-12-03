import { Component, Input, OnChanges, OnDestroy, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { Observable, Subscription } from 'rxjs';
import { TreeNode } from '../../../admin/models/tree-node.model';
import { BrandingBootstrapService } from '../../../core/theme/branding-bootstrap.service';

export type TreePhotoLoader = (associateId: string) => Observable<Blob>;

// Body of a filled tree card (admin Tree Explorer + My Tree), styled like an Aadhaar card:
// tricolor header band, photo left, ID/name right, leg business, designation footer. The host
// screens keep the positioned outer card (hover, tap, L/R badge, "+N more"); this is its content.
// Styles: .tree-card__* in _admin.scss.
@Component({
  selector: 'app-tree-node-card',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  template: `
    <div class="tree-card__band">{{ companyName }}</div>
    <div class="tree-card__body">
      <span class="tree-card__photo">
        <img *ngIf="photoUrl" [src]="photoUrl" alt="" />
        <ng-container *ngIf="!photoUrl">{{ node.name.charAt(0) }}</ng-container>
      </span>
      <div class="tree-card__who">
        <span class="tree-card__id">{{ node.userId }}</span>
        <span class="tree-card__name">{{ node.name }}</span>
      </div>
      <div class="tree-card__marks">
        <span class="tree-card__buyer" *ngIf="node.plotBuyer" [title]="'treeCard.plotBuyer' | translate">P</span>
        <span class="tree-card__red" *ngIf="node.red" [title]="'treeCard.red' | translate">R</span>
        <span
          class="tree-card__kyc"
          [class.tree-card__kyc--verified]="node.kycStatus === 'VERIFIED'"
          [class.tree-card__kyc--pending]="node.kycStatus === 'PENDING'"
          [class.tree-card__kyc--rejected]="node.kycStatus === 'REJECTED'"
          [title]="node.kycStatus"
        ></span>
      </div>
    </div>
    <div class="tree-card__bar"><div class="tree-card__bar-fill" [style.width.%]="leftPercent"></div></div>
    <div class="tree-card__legs">
      <div>
        <span>{{ 'treeCard.leftLeg' | translate }}</span>
        <b>{{ node.totalLeftBusiness | currency: 'INR' : 'symbol' : '1.0-0' }}</b>
      </div>
      <div>
        <span>{{ 'treeCard.rightLeg' | translate }}</span>
        <b>{{ node.totalRightBusiness | currency: 'INR' : 'symbol' : '1.0-0' }}</b>
      </div>
    </div>
    <div class="tree-card__designation">{{ node.designation ?? ('dashboard.designationValue' | translate) }}</div>
  `
})
export class TreeNodeCardComponent implements OnChanges, OnDestroy {
  @Input({ required: true }) node!: TreeNode;
  @Input() photoLoader: TreePhotoLoader | null = null;

  readonly companyName = inject(BrandingBootstrapService).getLast()?.displayName ?? '';
  photoUrl: string | null = null;
  private photoFor: string | null = null;
  private photoSub: Subscription | null = null;

  get leftPercent(): number {
    const total = this.node.totalLeftBusiness + this.node.totalRightBusiness;
    return total === 0 ? 50 : (this.node.totalLeftBusiness / total) * 100;
  }

  // ponytail: photo fetched per card instance; re-rooting refetches. Cache by id in a service if it shows up in the network panel.
  ngOnChanges(): void {
    const wanted = this.node.hasPhoto && this.photoLoader ? this.node.id : null;
    if (wanted === this.photoFor) return;
    this.clearPhoto();
    this.photoFor = wanted;
    if (wanted) {
      this.photoSub = this.photoLoader!(wanted).subscribe({
        next: blob => (this.photoUrl = URL.createObjectURL(blob)),
        error: () => (this.photoUrl = null)
      });
    }
  }

  ngOnDestroy(): void {
    this.clearPhoto();
  }

  private clearPhoto(): void {
    this.photoSub?.unsubscribe();
    this.photoSub = null;
    if (this.photoUrl) URL.revokeObjectURL(this.photoUrl);
    this.photoUrl = null;
  }
}
