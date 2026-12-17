-- Guest cabinet: a lead who registered in the centre's Telegram bot gets a GUEST login.

-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'GUEST';

-- AlterTable
ALTER TABLE "User" ADD COLUMN "leadId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "User_leadId_key" ON "User"("leadId");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE SET NULL ON UPDATE CASCADE;
