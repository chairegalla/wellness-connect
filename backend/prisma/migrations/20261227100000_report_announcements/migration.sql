-- CreateTable
CREATE TABLE "report_announcements" (
    "report_id" TEXT NOT NULL,
    "profile_id" UUID NOT NULL,
    "announced_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "report_announcements_pkey" PRIMARY KEY ("report_id")
);

-- CreateIndex
CREATE INDEX "report_announcements_profile_id_idx" ON "report_announcements"("profile_id");

-- AddForeignKey
ALTER TABLE "report_announcements" ADD CONSTRAINT "report_announcements_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
