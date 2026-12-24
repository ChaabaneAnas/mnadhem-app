-- Alone in its own migration: Postgres refuses to use an enum value in the
-- transaction that adds it.
ALTER TYPE "Courier" ADD VALUE 'X_DELIVERY';
