-- AlterEnum
ALTER TYPE "ActivityType" ADD VALUE 'PIN_REOPENED';

-- AlterTable
ALTER TABLE "Version" ADD COLUMN     "imageUrl" TEXT,
ALTER COLUMN "storageKey" DROP NOT NULL,
ALTER COLUMN "originalName" DROP NOT NULL,
ALTER COLUMN "mimeType" DROP NOT NULL,
ALTER COLUMN "sizeBytes" DROP NOT NULL,
ALTER COLUMN "width" DROP NOT NULL,
ALTER COLUMN "height" DROP NOT NULL;

-- Preserve existing normalized positions while switching to percentages.
ALTER TABLE "Pin" DROP CONSTRAINT "Pin_coordinates_check";
UPDATE "Pin" SET "x" = "x" * 100, "y" = "y" * 100;
ALTER TABLE "Pin" ADD CONSTRAINT "Pin_coordinates_check"
  CHECK ("x" >= 0 AND "x" <= 100 AND "y" >= 0 AND "y" <= 100);
