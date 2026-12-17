-- CreateEnum
CREATE TYPE "SubscriptionPaymentStatus" AS ENUM ('PENDING', 'CONFIRMED', 'REJECTED');

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "subscriptionEndsAt" TIMESTAMP(3),
ADD COLUMN     "tariffId" TEXT;

-- CreateTable
CREATE TABLE "Tariff" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "priceMonthly" DECIMAL(14,2) NOT NULL,
    "yearlyPaidMonths" INTEGER NOT NULL DEFAULT 10,
    "priceLifetime" DECIMAL(14,2),
    "maxStudents" INTEGER,
    "maxBranches" INTEGER,
    "maxUsers" INTEGER,
    "features" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "highlighted" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Tariff_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SubscriptionPayment" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "tariffId" TEXT,
    "tariffName" TEXT NOT NULL,
    "months" INTEGER NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "method" TEXT NOT NULL DEFAULT 'CARD',
    "status" "SubscriptionPaymentStatus" NOT NULL DEFAULT 'PENDING',
    "note" TEXT,
    "payerName" TEXT,
    "receiptPath" TEXT,
    "receiptMime" TEXT,
    "createdById" TEXT,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "rejectReason" TEXT,
    "periodStart" TIMESTAMP(3),
    "periodEnd" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SubscriptionPayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmailVerification" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "purpose" TEXT NOT NULL DEFAULT 'SIGNUP',
    "codeHash" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "ip" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmailVerification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlatformSetting" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlatformSetting_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "Tariff_code_key" ON "Tariff"("code");

-- CreateIndex
CREATE INDEX "SubscriptionPayment_status_createdAt_idx" ON "SubscriptionPayment"("status", "createdAt");

-- CreateIndex
CREATE INDEX "SubscriptionPayment_organizationId_createdAt_idx" ON "SubscriptionPayment"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "EmailVerification_email_purpose_createdAt_idx" ON "EmailVerification"("email", "purpose", "createdAt");

-- AddForeignKey
ALTER TABLE "Organization" ADD CONSTRAINT "Organization_tariffId_fkey" FOREIGN KEY ("tariffId") REFERENCES "Tariff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubscriptionPayment" ADD CONSTRAINT "SubscriptionPayment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubscriptionPayment" ADD CONSTRAINT "SubscriptionPayment_tariffId_fkey" FOREIGN KEY ("tariffId") REFERENCES "Tariff"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Default tariff catalog (edited later by the platform owner at /platform)
INSERT INTO "Tariff" ("id","code","name","description","priceMonthly","yearlyPaidMonths","priceLifetime","maxStudents","maxBranches","maxUsers","features","highlighted","isActive","position","updatedAt") VALUES
('tariff_start','START','Start','Kichik markaz uchun: kundalik ish — lidlar, o''quvchilar, guruhlar, davomat, to''lovlar.',199000,10,4990000,100,1,3,ARRAY[]::TEXT[],false,true,1,CURRENT_TIMESTAMP),
('tariff_business','BUSINESS','Biznes','O''rta markaz uchun: Telegram bot, o''quvchi kabineti, testlar, coin, moliya va hisobotlar.',499000,10,12490000,400,3,15,ARRAY['telegram_bot','student_portal','materials','coins','finance','teacher_kpi','reports','manychat']::TEXT[],true,true,2,CURRENT_TIMESTAMP),
('tariff_pro','PRO','Pro','Katta markaz va tarmoqlar uchun: hammasi cheksiz, e''lonlar, pulli kanal, o''z brendingiz.',990000,10,24900000,NULL,NULL,NULL,ARRAY['telegram_bot','student_portal','materials','coins','finance','teacher_kpi','reports','manychat','broadcasts','branding']::TEXT[],false,true,3,CURRENT_TIMESTAMP);
