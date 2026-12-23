-- CreateEnum
CREATE TYPE "BusinessAccountMode" AS ENUM ('OFF', 'CENTRE', 'PERSONAL');

-- CreateTable
CREATE TABLE "BusinessAccount" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "telegramUserId" BIGINT NOT NULL,
    "name" TEXT NOT NULL,
    "username" TEXT,
    "mode" "BusinessAccountMode" NOT NULL DEFAULT 'OFF',
    "instructions" TEXT NOT NULL DEFAULT '',
    "usageDay" TEXT NOT NULL DEFAULT '',
    "usageCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BusinessAccount_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BusinessAccount_organizationId_telegramUserId_key" ON "BusinessAccount"("organizationId", "telegramUserId");

-- AddForeignKey
ALTER TABLE "BusinessAccount" ADD CONSTRAINT "BusinessAccount_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
