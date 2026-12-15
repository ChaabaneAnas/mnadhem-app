-- A workspace above every store. Each existing store gets its own MERCHANT
-- workspace with the same name and slug, so logins, data and webhook URLs keep
-- working unchanged.

CREATE TABLE "Workspace" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "kind" "WorkspaceKind" NOT NULL DEFAULT 'MERCHANT',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Workspace_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Workspace_slug_key" ON "Workspace"("slug");

CREATE TABLE "WorkspaceMember" (
    "id" TEXT NOT NULL,
    "role" "StaffRole" NOT NULL DEFAULT 'STAFF',
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "workspaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    CONSTRAINT "WorkspaceMember_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "WorkspaceMember_workspaceId_userId_key" ON "WorkspaceMember"("workspaceId", "userId");
ALTER TABLE "WorkspaceMember" ADD CONSTRAINT "WorkspaceMember_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WorkspaceMember" ADD CONSTRAINT "WorkspaceMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill: one workspace per store. Ids are derived so the backfill is repeatable to reason about.
INSERT INTO "Workspace" ("id", "name", "slug", "kind", "createdAt", "updatedAt")
SELECT 'ws' || t."id", t."name", t."slug", 'MERCHANT', t."createdAt", CURRENT_TIMESTAMP FROM "Tenant" t;

ALTER TABLE "Tenant" ADD COLUMN "workspaceId" TEXT;
UPDATE "Tenant" SET "workspaceId" = 'ws' || "id";
ALTER TABLE "Tenant" ALTER COLUMN "workspaceId" SET NOT NULL;
CREATE INDEX "Tenant_workspaceId_idx" ON "Tenant"("workspaceId");
ALTER TABLE "Tenant" ADD CONSTRAINT "Tenant_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Staff move to the workspace; TenantMember is left for an office's client users (phase 3).
INSERT INTO "WorkspaceMember" ("id", "role", "joinedAt", "workspaceId", "userId")
SELECT 'wm' || m."id",
       CASE m."role" WHEN 'OWNER' THEN 'OWNER'::"StaffRole"
                     WHEN 'ADMIN' THEN 'ADMIN'::"StaffRole"
                     ELSE 'STAFF'::"StaffRole" END,
       m."joinedAt", 'ws' || m."tenantId", m."userId"
FROM "TenantMember" m;
DELETE FROM "TenantMember";

-- Carrier contracts belong to the workspace and serve all its stores.
ALTER TABLE "CourierAccount" ADD COLUMN "workspaceId" TEXT;
UPDATE "CourierAccount" SET "workspaceId" = 'ws' || "tenantId";
ALTER TABLE "CourierAccount" ALTER COLUMN "workspaceId" SET NOT NULL;
ALTER TABLE "CourierAccount" ADD CONSTRAINT "CourierAccount_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

DROP INDEX "CourierAccount_tenantId_courier_name_key";
DROP INDEX "CourierAccount_tenantId_automatic_key";
ALTER TABLE "CourierAccount" DROP CONSTRAINT "CourierAccount_tenantId_fkey";
ALTER TABLE "CourierAccount" DROP COLUMN "tenantId";

CREATE UNIQUE INDEX "CourierAccount_workspaceId_courier_name_key" ON "CourierAccount"("workspaceId", "courier", "name");
-- One account per automatic carrier per workspace; any number of manual ones.
CREATE UNIQUE INDEX "CourierAccount_workspaceId_automatic_key" ON "CourierAccount"("workspaceId", "courier") WHERE "courier" <> 'MANUAL';
