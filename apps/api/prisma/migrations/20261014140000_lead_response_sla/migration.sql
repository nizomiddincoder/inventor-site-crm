-- AlterTable
ALTER TABLE "Lead" ADD COLUMN "awaitingResponseSince" TIMESTAMP(3),
ADD COLUMN "slaAlertedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Lead_organizationId_awaitingResponseSince_idx" ON "Lead"("organizationId", "awaitingResponseSince");
