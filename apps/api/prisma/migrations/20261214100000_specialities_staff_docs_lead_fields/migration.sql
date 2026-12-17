ALTER TABLE "Organization" ADD COLUMN "specializations" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

ALTER TABLE "Lead" ADD COLUMN "region" TEXT;
ALTER TABLE "Lead" ADD COLUMN "amount" DECIMAL(14,2);

ALTER TYPE "LeadSource" ADD VALUE 'PHONE';

CREATE TABLE "StaffDocument" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "teacherId" TEXT,
    "userId" TEXT,
    "fileName" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "uploadedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StaffDocument_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "StaffDocument_organizationId_teacherId_idx" ON "StaffDocument"("organizationId", "teacherId");
CREATE INDEX "StaffDocument_organizationId_userId_idx" ON "StaffDocument"("organizationId", "userId");

ALTER TABLE "StaffDocument" ADD CONSTRAINT "StaffDocument_teacherId_fkey" FOREIGN KEY ("teacherId") REFERENCES "Teacher"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StaffDocument" ADD CONSTRAINT "StaffDocument_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
