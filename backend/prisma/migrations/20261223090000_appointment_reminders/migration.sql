-- CreateEnum
CREATE TYPE "reminder_kind" AS ENUM ('DAY_BEFORE', 'TWO_HOURS_BEFORE');

-- CreateTable
CREATE TABLE "appointment_reminders" (
    "id" UUID NOT NULL,
    "appointment_id" TEXT NOT NULL,
    "profile_id" UUID NOT NULL,
    "kind" "reminder_kind" NOT NULL,
    "due_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "appointment_reminders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "appointment_reminders_profile_id_idx" ON "appointment_reminders"("profile_id");

-- CreateIndex
CREATE INDEX "appointment_reminders_due_at_idx" ON "appointment_reminders"("due_at");

-- CreateIndex
CREATE UNIQUE INDEX "appointment_reminders_appointment_id_kind_key" ON "appointment_reminders"("appointment_id", "kind");

-- AddForeignKey
ALTER TABLE "appointment_reminders" ADD CONSTRAINT "appointment_reminders_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
