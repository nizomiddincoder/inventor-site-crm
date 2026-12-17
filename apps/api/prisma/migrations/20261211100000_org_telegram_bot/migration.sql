-- Per-centre Telegram bot: encrypted token, bot identity and status.

-- CreateEnum
CREATE TYPE "BotStatus" AS ENUM ('NONE', 'ACTIVE', 'ERROR');

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "botToken" TEXT,
ADD COLUMN     "botUsername" TEXT,
ADD COLUMN     "botTelegramId" TEXT,
ADD COLUMN     "botStatus" "BotStatus" NOT NULL DEFAULT 'NONE',
ADD COLUMN     "botError" TEXT,
ADD COLUMN     "botUpdatedAt" TIMESTAMP(3);

-- CreateIndex
CREATE UNIQUE INDEX "Organization_botTelegramId_key" ON "Organization"("botTelegramId");
