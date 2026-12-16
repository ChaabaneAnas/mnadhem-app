-- The pickup address moves from the Aramex account to the workspace, so every
-- carrier reads one address and Settings edits it in one place.

-- AlterTable
ALTER TABLE "Workspace"
    ADD COLUMN "pickupCompany" TEXT,
    ADD COLUMN "pickupContactName" TEXT,
    ADD COLUMN "pickupPhone" TEXT,
    ADD COLUMN "pickupCellPhone" TEXT,
    ADD COLUMN "pickupEmail" TEXT,
    ADD COLUMN "pickupLine1" TEXT,
    ADD COLUMN "pickupCity" TEXT,
    ADD COLUMN "pickupStateCode" TEXT,
    ADD COLUMN "pickupPostCode" TEXT,
    ADD COLUMN "pickupCountryCode" TEXT;

-- Carry over what merchants already entered. A partial unique index allows one
-- Aramex account per workspace, so this matches at most one row each.
UPDATE "Workspace" AS w
SET "pickupCompany"     = c."shipperCompany",
    "pickupContactName" = c."shipperContactName",
    "pickupPhone"       = c."shipperPhone",
    "pickupCellPhone"   = c."shipperCellPhone",
    "pickupEmail"       = c."shipperEmail",
    "pickupLine1"       = c."shipperLine1",
    "pickupCity"        = c."shipperCity",
    "pickupStateCode"   = c."shipperStateCode",
    "pickupPostCode"    = c."shipperPostCode",
    "pickupCountryCode" = c."shipperCountryCode"
FROM "CourierAccount" AS c
WHERE c."workspaceId" = w."id" AND c."courier" = 'ARAMEX';

-- AlterTable
ALTER TABLE "CourierAccount"
    DROP COLUMN "shipperCompany",
    DROP COLUMN "shipperContactName",
    DROP COLUMN "shipperPhone",
    DROP COLUMN "shipperCellPhone",
    DROP COLUMN "shipperEmail",
    DROP COLUMN "shipperLine1",
    DROP COLUMN "shipperCity",
    DROP COLUMN "shipperStateCode",
    DROP COLUMN "shipperPostCode",
    DROP COLUMN "shipperCountryCode";
