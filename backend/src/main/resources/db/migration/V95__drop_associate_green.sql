-- Red/Green by e-PIN price was rolled back; Green/Red are KYC-based again.
ALTER TABLE associate DROP COLUMN IF EXISTS green;
