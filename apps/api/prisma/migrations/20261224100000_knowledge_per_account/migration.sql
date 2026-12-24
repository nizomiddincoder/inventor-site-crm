-- AlterTable
ALTER TABLE "KnowledgeDocument" ADD COLUMN "scope" TEXT NOT NULL DEFAULT '';

-- DropIndex
DROP INDEX "KnowledgeDocument_organizationId_title_key";

-- CreateIndex
CREATE UNIQUE INDEX "KnowledgeDocument_organizationId_scope_title_key" ON "KnowledgeDocument"("organizationId", "scope", "title");
