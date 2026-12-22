-- CreateEnum
CREATE TYPE "Plan" AS ENUM ('STARTER', 'PRO', 'UNLIMITED');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'BANK_TRANSFER', 'D17');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'CONFIRMED', 'REJECTED');

-- AlterTable
ALTER TABLE "Workspace" ADD COLUMN     "paidUntil" TIMESTAMP(3) NOT NULL DEFAULT (timezone('UTC', now()) + '14 days'::interval),
ADD COLUMN     "plan" "Plan" NOT NULL DEFAULT 'STARTER';

-- CreateTable
CREATE TABLE "SubscriptionPayment" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "plan" "Plan" NOT NULL,
    "months" INTEGER NOT NULL,
    "amountMillimes" INTEGER NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "reference" TEXT,
    "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
    "declaredById" TEXT NOT NULL,
    "confirmedById" TEXT,
    "confirmedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SubscriptionPayment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SubscriptionPayment_workspaceId_createdAt_idx" ON "SubscriptionPayment"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "SubscriptionPayment_status_createdAt_idx" ON "SubscriptionPayment"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "SubscriptionPayment" ADD CONSTRAINT "SubscriptionPayment_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- At most one payment waiting for review per workspace (not expressible in Prisma).
CREATE UNIQUE INDEX "SubscriptionPayment_one_pending_per_workspace" ON "SubscriptionPayment"("workspaceId") WHERE "status" = 'PENDING';
