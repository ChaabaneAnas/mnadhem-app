-- Alone in its own migration: Postgres refuses to use an enum value in the
-- transaction that adds it, and the next migration's backfill uses these.
CREATE TYPE "WorkspaceKind" AS ENUM ('MERCHANT', 'FULFILLMENT');
CREATE TYPE "StaffRole" AS ENUM ('OWNER', 'ADMIN', 'STAFF');
