-- AlterTable
ALTER TABLE "CourierAccount"
  ADD COLUMN "name" TEXT NOT NULL DEFAULT 'Aramex',
  ADD COLUMN "trackingUrlTemplate" TEXT,
  ADD COLUMN "apiTokenCipher" TEXT;
-- The default only names the existing rows, which are all Aramex.
ALTER TABLE "CourierAccount" ALTER COLUMN "name" DROP DEFAULT;

DROP INDEX "CourierAccount_tenantId_key";
CREATE UNIQUE INDEX "CourierAccount_tenantId_courier_name_key" ON "CourierAccount"("tenantId", "courier", "name");
-- One account per automatic carrier; any number of manual ones.
CREATE UNIQUE INDEX "CourierAccount_tenantId_automatic_key" ON "CourierAccount"("tenantId", "courier") WHERE "courier" <> 'MANUAL';

-- Webhooks now match on the account, so older shipments need theirs filled in.
UPDATE "Shipment" s SET "courierAccountId" = a."id"
FROM "Order" o, "CourierAccount" a
WHERE s."orderId" = o."id" AND a."tenantId" = o."tenantId"
  AND a."courier" = s."courier" AND s."courierAccountId" IS NULL;

ALTER TABLE "Shipment" ALTER COLUMN "trackingNumber" DROP NOT NULL;
DROP INDEX "Shipment_trackingNumber_key";
CREATE UNIQUE INDEX "Shipment_courierAccountId_trackingNumber_key" ON "Shipment"("courierAccountId", "trackingNumber");
