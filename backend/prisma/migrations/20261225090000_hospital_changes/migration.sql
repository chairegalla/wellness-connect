-- CreateEnum
CREATE TYPE "hospital_change_kind" AS ENUM ('CANCELLED', 'MOVED');

-- CreateTable
CREATE TABLE "hospital_changes" (
    "id" UUID NOT NULL,
    "appointment_id" TEXT NOT NULL,
    "changed_at" TIMESTAMPTZ(3) NOT NULL,
    "kind" "hospital_change_kind" NOT NULL,
    "profile_id" UUID NOT NULL,
    "answered_at" TIMESTAMPTZ(3),
    "texted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "hospital_changes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sync_positions" (
    "name" TEXT NOT NULL,
    "synced_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "sync_positions_pkey" PRIMARY KEY ("name")
);

-- CreateIndex
CREATE INDEX "hospital_changes_profile_id_idx" ON "hospital_changes"("profile_id");

-- CreateIndex
CREATE INDEX "hospital_changes_texted_at_idx" ON "hospital_changes"("texted_at");

-- CreateIndex
CREATE UNIQUE INDEX "hospital_changes_appointment_id_changed_at_key" ON "hospital_changes"("appointment_id", "changed_at");

-- AddForeignKey
ALTER TABLE "hospital_changes" ADD CONSTRAINT "hospital_changes_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
