-- Active sessions, two-factor sign-in, password-change date, custom chat groups.

-- AlterEnum
ALTER TYPE "ChatType" ADD VALUE 'CUSTOM';

-- AlterTable
ALTER TABLE "User"
  ADD COLUMN "passwordChangedAt" TIMESTAMP(3),
  ADD COLUMN "totpSecretEnc" TEXT,
  ADD COLUMN "totpEnabledAt" TIMESTAMP(3),
  ADD COLUMN "totpLastStep" INTEGER;

-- AlterTable: existing refresh tokens each become their own session
ALTER TABLE "RefreshToken"
  ADD COLUMN "sessionId" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "lastUsedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "via" TEXT;
UPDATE "RefreshToken" SET "sessionId" = "id", "startedAt" = "createdAt", "lastUsedAt" = "createdAt";
ALTER TABLE "RefreshToken" ALTER COLUMN "sessionId" DROP DEFAULT;
CREATE INDEX "RefreshToken_sessionId_idx" ON "RefreshToken"("sessionId");

-- AlterTable
ALTER TABLE "ChatConversation"
  ADD COLUMN "title" TEXT,
  ADD COLUMN "createdById" TEXT;

-- CreateTable
CREATE TABLE "RecoveryCode" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RecoveryCode_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RecoveryCode_userId_idx" ON "RecoveryCode"("userId");

-- AddForeignKey
ALTER TABLE "RecoveryCode" ADD CONSTRAINT "RecoveryCode_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
