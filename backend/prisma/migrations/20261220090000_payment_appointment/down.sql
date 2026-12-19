-- DropIndex
DROP INDEX "payment_attempts_appointment_id_idx";

-- AlterTable
ALTER TABLE "payment_attempts" DROP COLUMN "appointment_id";
