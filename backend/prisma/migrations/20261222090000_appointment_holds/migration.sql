-- CreateEnum
CREATE TYPE "appointment_hold_status" AS ENUM ('HELD', 'BOOKED', 'RELEASED');

-- CreateTable
CREATE TABLE "appointment_holds" (
    "id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "profile_id" UUID NOT NULL,
    "slot_id" TEXT NOT NULL,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "his_hold_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "prepay_paise" INTEGER,
    "status" "appointment_hold_status" NOT NULL DEFAULT 'HELD',
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "appointment_id" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "appointment_holds_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "appointment_holds_his_hold_id_key" ON "appointment_holds"("his_hold_id");

-- CreateIndex
CREATE INDEX "appointment_holds_account_id_idx" ON "appointment_holds"("account_id");

-- CreateIndex
CREATE INDEX "appointment_holds_profile_id_slot_id_idx" ON "appointment_holds"("profile_id", "slot_id");

-- CreateIndex
CREATE INDEX "appointment_holds_status_expires_at_idx" ON "appointment_holds"("status", "expires_at");

-- AddForeignKey
ALTER TABLE "appointment_holds" ADD CONSTRAINT "appointment_holds_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_holds" ADD CONSTRAINT "appointment_holds_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
