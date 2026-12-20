-- CreateTable
CREATE TABLE "insurance_policies" (
    "id" UUID NOT NULL,
    "profile_id" UUID NOT NULL,
    "insurer_id" TEXT NOT NULL,
    "policy_number_encrypted" TEXT NOT NULL,
    "policy_number_ending" VARCHAR(4) NOT NULL,
    "holder_name" TEXT NOT NULL,
    "valid_from" DATE NOT NULL,
    "valid_to" DATE NOT NULL,
    "card_front_key" TEXT NOT NULL,
    "card_back_key" TEXT NOT NULL,
    "submitted_at" TIMESTAMPTZ(3),
    "expiry_notice_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "insurance_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "claim_query_notices" (
    "claim_id" TEXT NOT NULL,
    "raised_at" TIMESTAMPTZ(3) NOT NULL,
    "profile_id" UUID NOT NULL,
    "notified_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "claim_query_notices_pkey" PRIMARY KEY ("claim_id","raised_at")
);

-- CreateIndex
CREATE INDEX "insurance_policies_profile_id_idx" ON "insurance_policies"("profile_id");

-- CreateIndex
CREATE INDEX "insurance_policies_submitted_at_idx" ON "insurance_policies"("submitted_at");

-- CreateIndex
CREATE INDEX "insurance_policies_expiry_notice_at_valid_to_idx" ON "insurance_policies"("expiry_notice_at", "valid_to");

-- CreateIndex
CREATE INDEX "claim_query_notices_profile_id_idx" ON "claim_query_notices"("profile_id");

-- AddForeignKey
ALTER TABLE "insurance_policies" ADD CONSTRAINT "insurance_policies_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "claim_query_notices" ADD CONSTRAINT "claim_query_notices_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
