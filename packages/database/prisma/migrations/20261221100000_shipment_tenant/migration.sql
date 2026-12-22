-- Copy each shipment's store from its order, then require it.
ALTER TABLE "Shipment" ADD COLUMN "tenantId" TEXT;

UPDATE "Shipment" s SET "tenantId" = o."tenantId" FROM "Order" o WHERE o."id" = s."orderId";

ALTER TABLE "Shipment" ALTER COLUMN "tenantId" SET NOT NULL;

-- DropIndex
DROP INDEX "Shipment_status_remittedAt_idx";

-- CreateIndex
CREATE INDEX "Shipment_tenantId_status_remittedAt_idx" ON "Shipment"("tenantId", "status", "remittedAt");

-- AddForeignKey
ALTER TABLE "Shipment" ADD CONSTRAINT "Shipment_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
