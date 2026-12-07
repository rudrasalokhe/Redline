-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "VersionStatus" ADD VALUE 'PROCESSING';
ALTER TYPE "VersionStatus" ADD VALUE 'READY';
ALTER TYPE "VersionStatus" ADD VALUE 'FAILED';

-- AlterTable
ALTER TABLE "Version" ADD COLUMN     "format" TEXT,
ADD COLUMN     "processingError" TEXT,
ADD COLUMN     "sourceETag" TEXT,
ADD COLUMN     "thumbnailKey" TEXT,
ADD COLUMN     "uploadKey" TEXT;

-- CreateTable
CREATE TABLE "UploadIntent" (
    "id" UUID NOT NULL,
    "fileKey" TEXT NOT NULL,
    "ownerId" UUID NOT NULL,
    "assetId" UUID NOT NULL,
    "originalName" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UploadIntent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "UploadIntent_fileKey_key" ON "UploadIntent"("fileKey");

-- CreateIndex
CREATE INDEX "UploadIntent_ownerId_assetId_idx" ON "UploadIntent"("ownerId", "assetId");

-- CreateIndex
CREATE INDEX "UploadIntent_expiresAt_idx" ON "UploadIntent"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "Version_uploadKey_key" ON "Version"("uploadKey");

-- AddForeignKey
ALTER TABLE "UploadIntent" ADD CONSTRAINT "UploadIntent_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UploadIntent" ADD CONSTRAINT "UploadIntent_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Processing/ready/failed versions have no approval metadata yet.
ALTER TABLE "Version" DROP CONSTRAINT "Version_approval_check";
ALTER TABLE "Version" ADD CONSTRAINT "Version_approval_check" CHECK (
  ("status" <> 'APPROVED' AND "approvedById" IS NULL AND "approvedAt" IS NULL AND "lockedAt" IS NULL)
  OR
  ("status" = 'APPROVED' AND "approvedById" IS NOT NULL AND "approvedAt" IS NOT NULL AND "lockedAt" IS NOT NULL)
);
ALTER TABLE "UploadIntent" ADD CONSTRAINT "UploadIntent_size_check" CHECK ("sizeBytes" > 0 AND "sizeBytes" <= 20971520);
