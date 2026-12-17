-- Group colour (schedule / lists)
ALTER TABLE "Group" ADD COLUMN     "color" TEXT;

-- Existing groups get a palette colour, in creation order per organization.
WITH palette AS (
  SELECT ARRAY['#3b82f6','#10b981','#f59e0b','#ef4444','#8b5cf6','#ec4899','#14b8a6','#f97316','#6366f1','#84cc16','#06b6d4','#d946ef'] AS c
), ordered AS (
  SELECT id, (row_number() OVER (PARTITION BY "organizationId" ORDER BY "createdAt", id) - 1) AS n FROM "Group"
)
UPDATE "Group" g SET "color" = (SELECT c[(o.n % 12) + 1] FROM palette) FROM ordered o WHERE o.id = g.id;

-- Other income (not student payments)
CREATE TABLE "Income" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "branchId" TEXT,
    "source" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "method" "PaymentMethod" NOT NULL DEFAULT 'CASH',
    "paidAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "description" TEXT NOT NULL,
    "payerName" TEXT,
    "note" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "Income_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Income_organizationId_paidAt_idx" ON "Income"("organizationId", "paidAt");
CREATE INDEX "Income_organizationId_branchId_idx" ON "Income"("organizationId", "branchId");

ALTER TABLE "Income" ADD CONSTRAINT "Income_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Income" ADD CONSTRAINT "Income_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Income" ADD CONSTRAINT "Income_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;