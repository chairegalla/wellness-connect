-- CreateTable
CREATE TABLE "video_visits" (
    "id" UUID NOT NULL,
    "appointment_id" TEXT NOT NULL,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "profile_id" UUID NOT NULL,
    "doctor_key_hash" CHAR(64),
    "doctor_link_sent_at" TIMESTAMPTZ(3),
    "room_id" TEXT,
    "patient_joined_at" TIMESTAMPTZ(3),
    "doctor_joined_at" TIMESTAMPTZ(3),
    "joined_account_id" UUID,
    "identity_confirmed_at" TIMESTAMPTZ(3),
    "doctor_missed_at" TIMESTAMPTZ(3),
    "outcome_saved_at" TIMESTAMPTZ(3),
    "his_visit_id" TEXT,
    "prescription_id" TEXT,
    "closed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "video_visits_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "video_visits_appointment_id_starts_at_key" ON "video_visits"("appointment_id", "starts_at");

-- CreateIndex
CREATE INDEX "video_visits_profile_id_idx" ON "video_visits"("profile_id");

-- CreateIndex
CREATE INDEX "video_visits_joined_account_id_idx" ON "video_visits"("joined_account_id");

-- CreateIndex
CREATE INDEX "video_visits_closed_at_starts_at_idx" ON "video_visits"("closed_at", "starts_at");

-- AddForeignKey
ALTER TABLE "video_visits" ADD CONSTRAINT "video_visits_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "video_visits" ADD CONSTRAINT "video_visits_joined_account_id_fkey" FOREIGN KEY ("joined_account_id") REFERENCES "accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- No prescription without a confirmed identity.
ALTER TABLE "video_visits" ADD CONSTRAINT "video_visits_prescription_check"
    CHECK ("prescription_id" IS NULL OR "identity_confirmed_at" IS NOT NULL);

-- One consent of each account for each video consultation.
CREATE UNIQUE INDEX "consents_telemedicine_key" ON "consents"("account_id", "reference_id")
    WHERE "type" = 'TELEMEDICINE' AND "withdrawn_at" IS NULL;

-- The video consultations booked already. Each has a check 30 minutes after its start.
INSERT INTO "video_visits" ("id", "appointment_id", "starts_at", "profile_id", "updated_at")
SELECT gen_random_uuid(), "appointment_id", "due_at" - INTERVAL '30 minutes', "profile_id", CURRENT_TIMESTAMP
FROM "video_no_show_checks";
