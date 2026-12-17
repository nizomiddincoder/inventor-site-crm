-- CreateEnum
CREATE TYPE "ChatType" AS ENUM ('DIRECT', 'GROUP');

-- AlterTable
ALTER TABLE "ChatConversation" ADD COLUMN     "groupId" TEXT,
ADD COLUMN     "type" "ChatType" NOT NULL DEFAULT 'DIRECT',
ALTER COLUMN "directKey" DROP NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "ChatConversation_groupId_key" ON "ChatConversation"("groupId");

-- AddForeignKey
ALTER TABLE "ChatConversation" ADD CONSTRAINT "ChatConversation_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group"("id") ON DELETE CASCADE ON UPDATE CASCADE;

