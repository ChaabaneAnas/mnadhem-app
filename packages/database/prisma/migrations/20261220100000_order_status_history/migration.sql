-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "customerPhoneKey" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "statusChangedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateTable
CREATE TABLE "OrderStatusEvent" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "from" "OrderStatus",
    "to" "OrderStatus" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderStatusEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OrderStatusEvent_orderId_createdAt_idx" ON "OrderStatusEvent"("orderId", "createdAt");

-- CreateIndex
CREATE INDEX "Order_tenantId_customerPhoneKey_idx" ON "Order"("tenantId", "customerPhoneKey");

-- AddForeignKey
ALTER TABLE "OrderStatusEvent" ADD CONSTRAINT "OrderStatusEvent_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Existing orders: the last edit is the best guess at when the status last
-- changed, and the phone key comes from the stored number.
UPDATE "Order"
SET "statusChangedAt" = "updatedAt",
    "customerPhoneKey" = right(regexp_replace("customerPhone", '\D', '', 'g'), 8);

-- Kept in the database rather than in the API: orders change status from
-- buttons, webhooks, carrier polling and scripts, and every one is covered here.
-- Timestamps are UTC to match the columns Prisma writes, whatever the session
-- time zone.
CREATE FUNCTION order_before_write() RETURNS trigger AS $$
BEGIN
  NEW."customerPhoneKey" := right(regexp_replace(NEW."customerPhone", '\D', '', 'g'), 8);
  IF TG_OP = 'UPDATE' AND NEW."status" IS DISTINCT FROM OLD."status" THEN
    NEW."statusChangedAt" := now() AT TIME ZONE 'UTC';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER order_before_write
BEFORE INSERT OR UPDATE ON "Order"
FOR EACH ROW EXECUTE FUNCTION order_before_write();

CREATE FUNCTION order_status_logged() RETURNS trigger AS $$
BEGIN
  INSERT INTO "OrderStatusEvent" ("id", "orderId", "from", "to", "createdAt")
  VALUES (gen_random_uuid()::text, NEW."id", OLD."status", NEW."status", NEW."statusChangedAt");
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER order_status_logged
AFTER UPDATE OF "status" ON "Order"
FOR EACH ROW WHEN (NEW."status" IS DISTINCT FROM OLD."status")
EXECUTE FUNCTION order_status_logged();
