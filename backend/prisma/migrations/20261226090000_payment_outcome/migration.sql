-- CreateEnum
CREATE TYPE "payment_outcome" AS ENUM ('RECORDED', 'BOOKED', 'REFUNDED');

-- AlterTable
ALTER TABLE "payment_attempts" ADD COLUMN     "expires_at" TIMESTAMPTZ(3),
ADD COLUMN     "outcome" "payment_outcome";

-- CreateIndex
CREATE INDEX "payment_attempts_status_outcome_idx" ON "payment_attempts"("status", "outcome");
