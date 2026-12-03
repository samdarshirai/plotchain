export interface TreeNode {
  id: string;
  userId: string;
  name: string;
  designation: string | null;
  kycStatus: 'PENDING' | 'VERIFIED' | 'REJECTED';
  position: string | null;
  leftLegVolume: number;
  rightLegVolume: number;
  totalLeftBusiness: number;
  totalRightBusiness: number;
  skewedLegsFlag: boolean;
  stagnantFlag: boolean;
  plotBuyer: boolean;
  hasPhoto?: boolean;
  // Admin Tree Explorer only (absent on My Tree): joined without a >= 1100 e-PIN, not moved to Green.
  red?: boolean;
  children: TreeNode[];
}
