import { AdminAssociateSummary } from './admin-associate-summary.model';

export interface AdminAssociatePage {
  associates: AdminAssociateSummary[];
  page: number;
  size: number;
  totalElements: number;
  // Rows this admin may permanently delete (no business, nobody under them); empty for managers.
  deletableIds?: string[];
}

export interface AdminAssociateFilters {
  search?: string;
  kycStatus?: string;
  excludeKycStatus?: string;
  status?: string;
  joinedFrom?: string;
  joinedTo?: string;
  newestFirst?: string;
  leg?: string;
  sponsoredOnly?: string;
  includeSelf?: string;
}
