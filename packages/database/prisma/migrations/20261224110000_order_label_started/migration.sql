-- Set while a carrier is being asked for a label, so nothing else changes the order meanwhile.
ALTER TABLE "Order" ADD COLUMN "labelStartedAt" TIMESTAMP(3);
