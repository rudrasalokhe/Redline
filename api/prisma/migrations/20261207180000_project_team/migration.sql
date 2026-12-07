CREATE TYPE "ProjectRole" AS ENUM ('EDITOR', 'VIEWER');
ALTER TYPE "ActivityType" ADD VALUE 'TEAM_UPDATED';
CREATE TABLE "ProjectMember" (
  "projectId" UUID NOT NULL REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "userId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "role" "ProjectRole" NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("projectId", "userId")
);
CREATE INDEX "ProjectMember_userId_idx" ON "ProjectMember"("userId");
