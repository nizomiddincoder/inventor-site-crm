-- Coins (gamification): ledger, gift shop, purchases; per-organization rules.

-- CreateEnum
CREATE TYPE "CoinKind" AS ENUM ('ATTENDANCE', 'QUIZ', 'MANUAL', 'PURCHASE', 'REFUND');

-- CreateEnum
CREATE TYPE "CoinRedemptionStatus" AS ENUM ('PENDING', 'DELIVERED', 'CANCELLED');

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "coinSettings" JSONB;

-- CreateTable
CREATE TABLE "CoinTransaction" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "kind" "CoinKind" NOT NULL,
    "sourceKey" TEXT,
    "sourceState" TEXT,
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CoinTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CoinReward" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "imageUrl" TEXT,
    "price" INTEGER NOT NULL,
    "stock" INTEGER,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "CoinReward_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CoinRedemption" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "rewardId" TEXT NOT NULL,
    "rewardName" TEXT NOT NULL,
    "price" INTEGER NOT NULL,
    "status" "CoinRedemptionStatus" NOT NULL DEFAULT 'PENDING',
    "note" TEXT,
    "handledById" TEXT,
    "handledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CoinRedemption_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CoinTransaction_organizationId_studentId_createdAt_idx" ON "CoinTransaction"("organizationId", "studentId", "createdAt");

-- CreateIndex
CREATE INDEX "CoinTransaction_organizationId_createdAt_idx" ON "CoinTransaction"("organizationId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CoinTransaction_organizationId_sourceKey_key" ON "CoinTransaction"("organizationId", "sourceKey");

-- CreateIndex
CREATE INDEX "CoinReward_organizationId_isActive_idx" ON "CoinReward"("organizationId", "isActive");

-- CreateIndex
CREATE INDEX "CoinRedemption_organizationId_status_createdAt_idx" ON "CoinRedemption"("organizationId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "CoinRedemption_studentId_idx" ON "CoinRedemption"("studentId");

-- AddForeignKey
ALTER TABLE "CoinTransaction" ADD CONSTRAINT "CoinTransaction_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoinTransaction" ADD CONSTRAINT "CoinTransaction_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoinReward" ADD CONSTRAINT "CoinReward_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoinRedemption" ADD CONSTRAINT "CoinRedemption_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoinRedemption" ADD CONSTRAINT "CoinRedemption_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoinRedemption" ADD CONSTRAINT "CoinRedemption_rewardId_fkey" FOREIGN KEY ("rewardId") REFERENCES "CoinReward"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
