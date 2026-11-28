BEGIN;
SET LOCAL lock_timeout = '10s';
ALTER TABLE "Asset" DROP CONSTRAINT "asset_availability";
ALTER TABLE "Asset" ADD CONSTRAINT "asset_availability" CHECK (
  availability IN ('available','reserved','borrowed','installed','pending_inspection','blocked','voided')
  AND (availability <> 'voided' OR ("loanId" IS NULL AND "requestId" IS NULL AND "custodianId" IS NULL))
);
COMMIT;
