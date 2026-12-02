import { AdminAssociateSummary } from './admin-associate-summary.model';

export interface AdminAssociatePage {
  associates: AdminAssociateSummary[];
  page: number;
  size: number;
  totalElements: number;
}

export interface AdminAssociateFilters {
  search?: string;
  kycStatus?: string;
  excludeKycStatus?: string;
  // Red/Green column: 'true' = Green, 'false' = Red.
  green?: string;
  status?: string;
  joinedFrom?: string;
  joinedTo?: string;
  newestFirst?: string;
  leg?: string;
  sponsoredOnly?: string;
  includeSelf?: string;
}
