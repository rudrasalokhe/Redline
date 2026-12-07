CREATE TABLE "ShareLink" (
  "token" TEXT PRIMARY KEY,
  "assetId" UUID NOT NULL REFERENCES "Asset"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "createdById" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "ShareLink_assetId_idx" ON "ShareLink"("assetId");
CREATE INDEX "ShareLink_createdById_idx" ON "ShareLink"("createdById");
CREATE INDEX "ShareLink_expiresAt_idx" ON "ShareLink"("expiresAt");
ALTER TABLE "Pin" ALTER COLUMN "authorId" DROP NOT NULL, ADD COLUMN "clientName" TEXT;
ALTER TABLE "Comment" ALTER COLUMN "authorId" DROP NOT NULL, ADD COLUMN "clientName" TEXT;
ALTER TABLE "ActivityLog" ALTER COLUMN "actorId" DROP NOT NULL, ADD COLUMN "clientName" TEXT;
ALTER TABLE "Version" ADD COLUMN "approvedByName" TEXT;
ALTER TABLE "Version" DROP CONSTRAINT "Version_approval_check";
ALTER TABLE "Version" ADD CONSTRAINT "Version_approval_check" CHECK (
  ("status" <> 'APPROVED' AND "approvedById" IS NULL AND "approvedByName" IS NULL AND "approvedAt" IS NULL AND "lockedAt" IS NULL)
  OR
  ("status" = 'APPROVED' AND ("approvedById" IS NOT NULL OR length(btrim("approvedByName")) > 0) AND "approvedAt" IS NOT NULL AND "lockedAt" IS NOT NULL)
);
ALTER TABLE "Pin" ADD CONSTRAINT "Pin_identity_check" CHECK ("authorId" IS NOT NULL OR ("clientName" IS NOT NULL AND length(btrim("clientName")) > 0));
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_identity_check" CHECK ("authorId" IS NOT NULL OR ("clientName" IS NOT NULL AND length(btrim("clientName")) > 0));
ALTER TABLE "ActivityLog" ADD CONSTRAINT "ActivityLog_identity_check" CHECK ("actorId" IS NOT NULL OR ("clientName" IS NOT NULL AND length(btrim("clientName")) > 0));
