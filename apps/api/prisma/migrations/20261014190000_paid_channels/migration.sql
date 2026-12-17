-- CreateEnum
CREATE TYPE "ChannelMemberStatus" AS ENUM ('MEMBER', 'LEFT');

-- CreateTable
CREATE TABLE "PaidChannel" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "chatId" BIGINT NOT NULL,
    "title" TEXT NOT NULL,
    "inviteLink" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaidChannel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChannelSubscription" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "paidChannelId" TEXT NOT NULL,
    "telegramUserId" BIGINT,
    "phone" TEXT,
    "phoneKey" TEXT,
    "fullName" TEXT,
    "claimCode" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "warned3dFor" TIMESTAMP(3),
    "warned1dFor" TIMESTAMP(3),
    "expiredHandledFor" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChannelSubscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChannelSubscriptionPayment" (
    "id" TEXT NOT NULL,
    "paidChannelId" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "days" INTEGER,
    "amount" DECIMAL(14,2),
    "expiresAtAfter" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChannelSubscriptionPayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChannelMember" (
    "id" TEXT NOT NULL,
    "paidChannelId" TEXT NOT NULL,
    "telegramUserId" BIGINT NOT NULL,
    "username" TEXT,
    "firstName" TEXT,
    "status" "ChannelMemberStatus" NOT NULL DEFAULT 'MEMBER',
    "source" TEXT NOT NULL,
    "joinedAt" TIMESTAMP(3),
    "leftAt" TIMESTAMP(3),
    "lastCheckedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChannelMember_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PaidChannel_chatId_key" ON "PaidChannel"("chatId");

-- CreateIndex
CREATE UNIQUE INDEX "ChannelSubscription_claimCode_key" ON "ChannelSubscription"("claimCode");

-- CreateIndex
CREATE INDEX "ChannelSubscription_paidChannelId_expiresAt_idx" ON "ChannelSubscription"("paidChannelId", "expiresAt");

-- CreateIndex
CREATE INDEX "ChannelSubscription_paidChannelId_phoneKey_idx" ON "ChannelSubscription"("paidChannelId", "phoneKey");

-- CreateIndex
CREATE UNIQUE INDEX "ChannelSubscription_paidChannelId_telegramUserId_key" ON "ChannelSubscription"("paidChannelId", "telegramUserId");

-- CreateIndex
CREATE UNIQUE INDEX "ChannelSubscriptionPayment_paidChannelId_externalId_key" ON "ChannelSubscriptionPayment"("paidChannelId", "externalId");

-- CreateIndex
CREATE INDEX "ChannelMember_paidChannelId_status_idx" ON "ChannelMember"("paidChannelId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ChannelMember_paidChannelId_telegramUserId_key" ON "ChannelMember"("paidChannelId", "telegramUserId");

-- AddForeignKey
ALTER TABLE "PaidChannel" ADD CONSTRAINT "PaidChannel_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChannelSubscription" ADD CONSTRAINT "ChannelSubscription_paidChannelId_fkey" FOREIGN KEY ("paidChannelId") REFERENCES "PaidChannel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChannelSubscriptionPayment" ADD CONSTRAINT "ChannelSubscriptionPayment_paidChannelId_fkey" FOREIGN KEY ("paidChannelId") REFERENCES "PaidChannel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChannelSubscriptionPayment" ADD CONSTRAINT "ChannelSubscriptionPayment_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "ChannelSubscription"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChannelMember" ADD CONSTRAINT "ChannelMember_paidChannelId_fkey" FOREIGN KEY ("paidChannelId") REFERENCES "PaidChannel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

