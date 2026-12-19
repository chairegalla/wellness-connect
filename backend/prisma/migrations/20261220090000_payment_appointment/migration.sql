-- AlterTable
ALTER TABLE "payment_attempts" ADD COLUMN     "appointment_id" TEXT;

-- CreateIndex
CREATE INDEX "payment_attempts_appointment_id_idx" ON "payment_attempts"("appointment_id");
