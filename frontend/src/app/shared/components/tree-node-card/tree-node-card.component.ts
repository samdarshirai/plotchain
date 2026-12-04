import { Component, Input, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { TreeNode } from '../../../admin/models/tree-node.model';
import { AvatarComponent } from '../avatar/avatar.component';
import { AvatarScope } from '../../services/avatar-photo.service';
import { BrandingBootstrapService } from '../../../core/theme/branding-bootstrap.service';

// Body of a filled tree card (admin Tree Explorer + My Tree), styled like an Aadhaar card:
// tricolor header band, photo left, ID/name right, leg business, designation footer. The host
// screens keep the positioned outer card (hover, tap, L/R badge, "+N more"); this is its content.
// Styles: .tree-card__* in _admin.scss.
@Component({
  selector: 'app-tree-node-card',
  standalone: true,
  imports: [CommonModule, TranslateModule, AvatarComponent],
  template: `
    <div class="tree-card__band">{{ companyName }}</div>
    <div class="tree-card__body">
      <span class="tree-card__photo">
        <app-avatar [name]="node.name" [letters]="1" [associateId]="node.id" [scope]="photoScope" [hasPhoto]="!!node.hasPhoto" />
      </span>
      <div class="tree-card__who">
        <span class="tree-card__id">{{ node.userId }}</span>
        <span class="tree-card__name">{{ node.name }}</span>
      </div>
      <div class="tree-card__marks">
        <span class="tree-card__buyer" *ngIf="node.plotBuyer" [title]="'treeCard.plotBuyer' | translate">P</span>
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
export class TreeNodeCardComponent {
  @Input({ required: true }) node!: TreeNode;
  /** Which photo endpoint to use for this host screen (admin explorer vs. an associate's own tree). */
  @Input() photoScope: AvatarScope = 'downline';

  readonly companyName = inject(BrandingBootstrapService).getLast()?.displayName ?? '';

  get leftPercent(): number {
    const total = this.node.totalLeftBusiness + this.node.totalRightBusiness;
    return total === 0 ? 50 : (this.node.totalLeftBusiness / total) * 100;
  }
}
