-- Every centre has its own bot: one Telegram user may be linked to several centres.

-- DropIndex
DROP INDEX "TelegramAccount_telegramUserId_key";

-- CreateIndex
CREATE UNIQUE INDEX "TelegramAccount_organizationId_telegramUserId_key" ON "TelegramAccount"("organizationId", "telegramUserId");

-- CreateIndex
CREATE INDEX "TelegramAccount_telegramUserId_idx" ON "TelegramAccount"("telegramUserId");
