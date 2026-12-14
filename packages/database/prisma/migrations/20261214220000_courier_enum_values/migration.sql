-- Alone in its own migration: Postgres refuses to use an enum value in the
-- transaction that adds it, and the next migration's partial index needs MANUAL.
ALTER TYPE "Courier" ADD VALUE 'FIRST_DELIVERY';
ALTER TYPE "Courier" ADD VALUE 'MANUAL';
