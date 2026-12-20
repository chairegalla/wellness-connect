-- DropIndex
DROP INDEX "payment_attempts_status_outcome_idx";

-- AlterTable
ALTER TABLE "payment_attempts" DROP COLUMN "outcome", DROP COLUMN "expires_at";

-- DropEnum
DROP TYPE "payment_outcome";
