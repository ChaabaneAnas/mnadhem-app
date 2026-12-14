-- Order references belong to the merchant, so they only need to be unique within
-- a store. The new index is looser than the old one, so no existing row can
-- violate it. Created first so uniqueness is never left unenforced.
CREATE UNIQUE INDEX "Order_tenantId_reference_key" ON "Order"("tenantId", "reference");

DROP INDEX "Order_reference_key";
