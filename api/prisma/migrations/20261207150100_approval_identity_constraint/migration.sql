ALTER TABLE "Version" DROP CONSTRAINT "Version_approval_check";
ALTER TABLE "Version" ADD CONSTRAINT "Version_approval_check" CHECK (
  ("status" <> 'APPROVED' AND "approvedById" IS NULL AND "approvedByName" IS NULL AND "approvedAt" IS NULL AND "lockedAt" IS NULL)
  OR
  ("status" = 'APPROVED' AND ("approvedById" IS NOT NULL OR ("approvedByName" IS NOT NULL AND length(btrim("approvedByName")) > 0)) AND "approvedAt" IS NOT NULL AND "lockedAt" IS NOT NULL)
);
