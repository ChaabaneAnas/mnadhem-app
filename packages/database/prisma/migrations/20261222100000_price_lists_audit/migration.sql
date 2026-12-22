-- AlterTable
ALTER TABLE "SubscriptionPayment" ADD COLUMN     "priceListId" TEXT;

-- AlterTable
ALTER TABLE "Workspace" ADD COLUMN     "adminNote" TEXT,
ADD COLUMN     "customMonthlyMillimes" INTEGER;

-- CreateTable
CREATE TABLE "PriceList" (
    "id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "effectiveFrom" TIMESTAMP(3),
    "plans" JSONB NOT NULL,
    "periods" JSONB NOT NULL,
    "trialDays" INTEGER NOT NULL,
    "graceDays" INTEGER NOT NULL,
    "warnDays" INTEGER NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PriceList_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdminAction" (
    "id" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "workspaceId" TEXT,
    "reason" TEXT,
    "detail" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdminAction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PriceList_version_key" ON "PriceList"("version");

-- CreateIndex
CREATE INDEX "PriceList_effectiveFrom_idx" ON "PriceList"("effectiveFrom");

-- CreateIndex
CREATE INDEX "AdminAction_createdAt_idx" ON "AdminAction"("createdAt");

-- CreateIndex
CREATE INDEX "AdminAction_workspaceId_createdAt_idx" ON "AdminAction"("workspaceId", "createdAt");

-- AddForeignKey
ALTER TABLE "SubscriptionPayment" ADD CONSTRAINT "SubscriptionPayment_priceListId_fkey" FOREIGN KEY ("priceListId") REFERENCES "PriceList"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdminAction" ADD CONSTRAINT "AdminAction_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- At most one draft (a version with no start date). Not expressible in Prisma.
CREATE UNIQUE INDEX "PriceList_one_draft" ON "PriceList" ((true)) WHERE "effectiveFrom" IS NULL;

-- Version 1 holds the prices that were in code, live from the start, so nothing changes.
INSERT INTO "PriceList" ("id", "version", "effectiveFrom", "plans", "periods", "trialDays", "graceDays", "warnDays", "updatedAt")
VALUES (
  'pricelist_v1', 1, '2026-01-01 00:00:00',
  '[{"plan":"STARTER","name":"Starter","monthlyMillimes":49000,"orders":300,"visible":true},
    {"plan":"PRO","name":"Pro","monthlyMillimes":99000,"orders":1500,"visible":true},
    {"plan":"UNLIMITED","name":"Unlimited","monthlyMillimes":199000,"orders":null,"visible":true}]',
  '[{"months":1,"discountPct":0,"offered":true},{"months":3,"discountPct":0,"offered":true},
    {"months":6,"discountPct":10,"offered":true},{"months":12,"discountPct":20,"offered":true}]',
  14, 7, 7, timezone('UTC', now())
);

UPDATE "SubscriptionPayment" SET "priceListId" = 'pricelist_v1';
