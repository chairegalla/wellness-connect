-- AlterTable
ALTER TABLE "sessions" ADD COLUMN     "pin_hash" TEXT,
ADD COLUMN     "step_up_key_hash" CHAR(64),
ADD COLUMN     "wrong_pins" INTEGER NOT NULL DEFAULT 0;
