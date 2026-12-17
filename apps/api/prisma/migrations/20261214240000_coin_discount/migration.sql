-- Coins turned into a course discount
ALTER TABLE "CoinTransaction" ADD COLUMN "enrollmentId" TEXT;
ALTER TABLE "CoinTransaction" ADD COLUMN "discountAmount" DECIMAL(14,2);
CREATE INDEX "CoinTransaction_enrollmentId_idx" ON "CoinTransaction"("enrollmentId");
