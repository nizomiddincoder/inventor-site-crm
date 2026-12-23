-- AlterTable
ALTER TABLE "Conversation" ADD COLUMN     "aiPausedUntil" TIMESTAMP(3),
ADD COLUMN     "businessConnectionId" TEXT;

-- AlterTable
ALTER TABLE "ConversationMessage" ADD COLUMN     "ai" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "AiAssistantSettings" (
    "organizationId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "businessEnabled" BOOLEAN NOT NULL DEFAULT false,
    "model" TEXT NOT NULL DEFAULT 'claude-opus-5-6',
    "apiKey" TEXT,
    "dailyLimit" INTEGER NOT NULL DEFAULT 300,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiAssistantSettings_pkey" PRIMARY KEY ("organizationId")
);

-- CreateTable
CREATE TABLE "KnowledgeDocument" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KnowledgeDocument_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "KnowledgeDocument_organizationId_title_key" ON "KnowledgeDocument"("organizationId", "title");

-- AddForeignKey
ALTER TABLE "AiAssistantSettings" ADD CONSTRAINT "AiAssistantSettings_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KnowledgeDocument" ADD CONSTRAINT "KnowledgeDocument_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

