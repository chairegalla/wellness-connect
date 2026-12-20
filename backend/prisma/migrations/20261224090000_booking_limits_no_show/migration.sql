-- AlterTable
-- The defaults only fill in rows from before, whose 10 minutes are long over.
ALTER TABLE "appointment_holds" ADD COLUMN "doctor_id" TEXT NOT NULL DEFAULT '';
ALTER TABLE "appointment_holds" ALTER COLUMN "doctor_id" DROP DEFAULT;
ALTER TABLE "appointment_holds" ADD COLUMN "is_video" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "appointment_holds" ALTER COLUMN "is_video" DROP DEFAULT;

-- CreateTable
CREATE TABLE "video_no_show_checks" (
    "appointment_id" TEXT NOT NULL,
    "profile_id" UUID NOT NULL,
    "due_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "video_no_show_checks_pkey" PRIMARY KEY ("appointment_id")
);

-- CreateIndex
CREATE INDEX "video_no_show_checks_profile_id_idx" ON "video_no_show_checks"("profile_id");

-- CreateIndex
CREATE INDEX "video_no_show_checks_due_at_idx" ON "video_no_show_checks"("due_at");

-- AddForeignKey
ALTER TABLE "video_no_show_checks" ADD CONSTRAINT "video_no_show_checks_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
