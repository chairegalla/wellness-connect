-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "account_status" AS ENUM ('ACTIVE', 'DISABLED', 'ERASED');

-- CreateEnum
CREATE TYPE "gender" AS ENUM ('FEMALE', 'MALE', 'OTHER');

-- CreateEnum
CREATE TYPE "relationship" AS ENUM ('SELF', 'SPOUSE', 'CHILD', 'PARENT', 'SIBLING', 'OTHER');

-- CreateEnum
CREATE TYPE "link_end_reason" AS ENUM ('REMOVED_BY_HOLDER', 'REVOKED_BY_MEMBER', 'ADULT_CONSENT_EXPIRED', 'ACCOUNT_DELETED');

-- CreateEnum
CREATE TYPE "consent_type" AS ENUM ('TERMS_OF_USE', 'PRIVACY_POLICY', 'PROMOTIONS', 'TELEMEDICINE', 'GUARDIAN', 'FAMILY_LINK');

-- CreateEnum
CREATE TYPE "platform" AS ENUM ('ANDROID', 'IOS');

-- CreateEnum
CREATE TYPE "session_end_reason" AS ENUM ('SIGNED_OUT', 'SIGNED_OUT_REMOTELY', 'EXPIRED', 'TOKEN_REUSED', 'ACCOUNT_DELETED');

-- CreateEnum
CREATE TYPE "medication_source" AS ENUM ('PRESCRIPTION', 'MANUAL');

-- CreateEnum
CREATE TYPE "dose_status" AS ENUM ('TAKEN', 'SKIPPED', 'MISSED');

-- CreateEnum
CREATE TYPE "payment_purpose" AS ENUM ('BILL', 'DEPOSIT', 'APPOINTMENT', 'PHARMACY_ORDER');

-- CreateEnum
CREATE TYPE "payment_status" AS ENUM ('PENDING', 'PAID', 'FAILED');

-- CreateEnum
CREATE TYPE "refund_status" AS ENUM ('INITIATED', 'PROCESSED', 'FAILED');

-- CreateEnum
CREATE TYPE "notification_category" AS ENUM ('APPOINTMENTS', 'REPORTS', 'PAYMENTS', 'PHARMACY_ORDERS', 'INSURANCE', 'PROMOTIONS', 'ACCOUNT_SECURITY');

-- CreateEnum
CREATE TYPE "data_request_type" AS ENUM ('EXPORT', 'DELETION');

-- CreateEnum
CREATE TYPE "data_request_status" AS ENUM ('PENDING', 'IN_PROGRESS', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "audit_actor_type" AS ENUM ('ACCOUNT', 'STAFF', 'SYSTEM');

-- CreateEnum
CREATE TYPE "audit_outcome" AS ENUM ('SUCCESS', 'DENIED', 'FAILED');

-- CreateTable
CREATE TABLE "accounts" (
    "id" UUID NOT NULL,
    "mobile" VARCHAR(16),
    "status" "account_status" NOT NULL DEFAULT 'ACTIVE',
    "language" VARCHAR(35) NOT NULL DEFAULT 'en',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "disabled_at" TIMESTAMPTZ(3),
    "erased_at" TIMESTAMPTZ(3),

    CONSTRAINT "accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "profiles" (
    "id" UUID NOT NULL,
    "his_patient_id" TEXT NOT NULL,
    "full_name" TEXT NOT NULL,
    "date_of_birth" DATE NOT NULL,
    "gender" "gender" NOT NULL,
    "mobile" VARCHAR(16),
    "address" TEXT,
    "blood_group" VARCHAR(3),
    "allergies" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "emergency_contact_name" TEXT,
    "emergency_contact_mobile" VARCHAR(16),
    "emergency_contact_relationship" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "profile_links" (
    "id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "profile_id" UUID NOT NULL,
    "relationship" "relationship" NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "consent_due_at" TIMESTAMPTZ(3),
    "ended_at" TIMESTAMPTZ(3),
    "end_reason" "link_end_reason",

    CONSTRAINT "profile_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "consents" (
    "id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "profile_id" UUID,
    "type" "consent_type" NOT NULL,
    "text_version" TEXT NOT NULL,
    "relationship" "relationship",
    "reference_id" TEXT,
    "granted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "withdrawn_at" TIMESTAMPTZ(3),

    CONSTRAINT "consents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "device_id" TEXT NOT NULL,
    "device_model" TEXT NOT NULL,
    "platform" "platform" NOT NULL,
    "location" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_active_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "ended_at" TIMESTAMPTZ(3),
    "end_reason" "session_end_reason",

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refresh_tokens" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "used_at" TIMESTAMPTZ(3),

    CONSTRAINT "refresh_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device_tokens" (
    "id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "device_id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "platform" "platform" NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "device_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "medications" (
    "id" UUID NOT NULL,
    "profile_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "dosage" TEXT NOT NULL,
    "frequency" TEXT NOT NULL,
    "dose_times" TEXT[],
    "instructions" TEXT,
    "start_date" DATE NOT NULL,
    "end_date" DATE,
    "source" "medication_source" NOT NULL,
    "prescription_id" TEXT,
    "units_per_dose" DECIMAL(8,2),
    "units_remaining" DECIMAL(8,2),
    "refill_alerted_at" TIMESTAMPTZ(3),
    "allergy_warning_accepted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "removed_at" TIMESTAMPTZ(3),

    CONSTRAINT "medications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dose_logs" (
    "id" UUID NOT NULL,
    "medication_id" UUID NOT NULL,
    "scheduled_at" TIMESTAMPTZ(3) NOT NULL,
    "status" "dose_status" NOT NULL,
    "recorded_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dose_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_attempts" (
    "id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "profile_id" UUID,
    "branch_id" TEXT NOT NULL,
    "purpose" "payment_purpose" NOT NULL,
    "target_id" TEXT NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "status" "payment_status" NOT NULL DEFAULT 'PENDING',
    "idempotency_key" TEXT NOT NULL,
    "gateway_order_id" TEXT,
    "gateway_payment_id" TEXT,
    "method" TEXT,
    "failure_reason" TEXT,
    "his_receipt_id" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "paid_at" TIMESTAMPTZ(3),

    CONSTRAINT "payment_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refunds" (
    "id" UUID NOT NULL,
    "payment_attempt_id" UUID NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "status" "refund_status" NOT NULL DEFAULT 'INITIATED',
    "reason" TEXT NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "gateway_refund_id" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "processed_at" TIMESTAMPTZ(3),

    CONSTRAINT "refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "profile_id" UUID,
    "category" "notification_category" NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "deep_link" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "read_at" TIMESTAMPTZ(3),

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_preferences" (
    "account_id" UUID NOT NULL,
    "category" "notification_category" NOT NULL,
    "push_enabled" BOOLEAN NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "notification_preferences_pkey" PRIMARY KEY ("account_id","category")
);

-- CreateTable
CREATE TABLE "data_requests" (
    "id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "type" "data_request_type" NOT NULL,
    "status" "data_request_status" NOT NULL DEFAULT 'PENDING',
    "requested_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "due_at" TIMESTAMPTZ(3) NOT NULL,
    "completed_at" TIMESTAMPTZ(3),
    "file_key" TEXT,
    "file_expires_at" TIMESTAMPTZ(3),

    CONSTRAINT "data_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_log" (
    "id" BIGSERIAL NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actor_type" "audit_actor_type" NOT NULL,
    "actor_id" TEXT,
    "action" TEXT NOT NULL,
    "outcome" "audit_outcome" NOT NULL DEFAULT 'SUCCESS',
    "profile_id" UUID,
    "entity_type" TEXT,
    "entity_id" TEXT,
    "request_id" TEXT,
    "ip_address" INET,
    "metadata" JSONB,

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "accounts_mobile_idx" ON "accounts"("mobile");

-- CreateIndex
CREATE UNIQUE INDEX "profiles_his_patient_id_key" ON "profiles"("his_patient_id");

-- CreateIndex
CREATE INDEX "profile_links_account_id_idx" ON "profile_links"("account_id");

-- CreateIndex
CREATE INDEX "profile_links_profile_id_idx" ON "profile_links"("profile_id");

-- CreateIndex
CREATE INDEX "profile_links_consent_due_at_idx" ON "profile_links"("consent_due_at");

-- CreateIndex
CREATE INDEX "consents_account_id_type_idx" ON "consents"("account_id", "type");

-- CreateIndex
CREATE INDEX "consents_profile_id_idx" ON "consents"("profile_id");

-- CreateIndex
CREATE INDEX "sessions_account_id_device_id_idx" ON "sessions"("account_id", "device_id");

-- CreateIndex
CREATE INDEX "sessions_expires_at_idx" ON "sessions"("expires_at");

-- CreateIndex
CREATE INDEX "sessions_ended_at_idx" ON "sessions"("ended_at");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_tokens_token_hash_key" ON "refresh_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "refresh_tokens_session_id_idx" ON "refresh_tokens"("session_id");

-- CreateIndex
CREATE UNIQUE INDEX "device_tokens_token_key" ON "device_tokens"("token");

-- CreateIndex
CREATE UNIQUE INDEX "device_tokens_account_id_device_id_key" ON "device_tokens"("account_id", "device_id");

-- CreateIndex
CREATE INDEX "medications_profile_id_idx" ON "medications"("profile_id");

-- CreateIndex
CREATE UNIQUE INDEX "dose_logs_medication_id_scheduled_at_key" ON "dose_logs"("medication_id", "scheduled_at");

-- CreateIndex
CREATE UNIQUE INDEX "payment_attempts_idempotency_key_key" ON "payment_attempts"("idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "payment_attempts_gateway_order_id_key" ON "payment_attempts"("gateway_order_id");

-- CreateIndex
CREATE UNIQUE INDEX "payment_attempts_gateway_payment_id_key" ON "payment_attempts"("gateway_payment_id");

-- CreateIndex
CREATE INDEX "payment_attempts_account_id_created_at_idx" ON "payment_attempts"("account_id", "created_at");

-- CreateIndex
CREATE INDEX "payment_attempts_profile_id_idx" ON "payment_attempts"("profile_id");

-- CreateIndex
CREATE INDEX "payment_attempts_purpose_target_id_idx" ON "payment_attempts"("purpose", "target_id");

-- CreateIndex
CREATE INDEX "payment_attempts_status_created_at_idx" ON "payment_attempts"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "refunds_idempotency_key_key" ON "refunds"("idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "refunds_gateway_refund_id_key" ON "refunds"("gateway_refund_id");

-- CreateIndex
CREATE INDEX "refunds_payment_attempt_id_idx" ON "refunds"("payment_attempt_id");

-- CreateIndex
CREATE INDEX "refunds_status_created_at_idx" ON "refunds"("status", "created_at");

-- CreateIndex
CREATE INDEX "notifications_account_id_created_at_idx" ON "notifications"("account_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "notifications_profile_id_idx" ON "notifications"("profile_id");

-- CreateIndex
CREATE INDEX "notifications_created_at_idx" ON "notifications"("created_at");

-- CreateIndex
CREATE INDEX "data_requests_account_id_idx" ON "data_requests"("account_id");

-- CreateIndex
CREATE INDEX "data_requests_status_due_at_idx" ON "data_requests"("status", "due_at");

-- CreateIndex
CREATE INDEX "audit_log_occurred_at_idx" ON "audit_log"("occurred_at");

-- CreateIndex
CREATE INDEX "audit_log_actor_id_occurred_at_idx" ON "audit_log"("actor_id", "occurred_at");

-- CreateIndex
CREATE INDEX "audit_log_profile_id_occurred_at_idx" ON "audit_log"("profile_id", "occurred_at");

-- AddForeignKey
ALTER TABLE "profile_links" ADD CONSTRAINT "profile_links_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "profile_links" ADD CONSTRAINT "profile_links_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consents" ADD CONSTRAINT "consents_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consents" ADD CONSTRAINT "consents_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_tokens" ADD CONSTRAINT "device_tokens_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "medications" ADD CONSTRAINT "medications_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dose_logs" ADD CONSTRAINT "dose_logs_medication_id_fkey" FOREIGN KEY ("medication_id") REFERENCES "medications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_attempts" ADD CONSTRAINT "payment_attempts_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_attempts" ADD CONSTRAINT "payment_attempts_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_payment_attempt_id_fkey" FOREIGN KEY ("payment_attempt_id") REFERENCES "payment_attempts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "data_requests" ADD CONSTRAINT "data_requests_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Rules that Prisma's schema language cannot express. Keep these when editing.
-- ---------------------------------------------------------------------------

-- One account per mobile number, while letting a number register again after its account is deleted.
CREATE UNIQUE INDEX "accounts_active_mobile_key" ON "accounts"("mobile") WHERE "status" = 'ACTIVE';
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_active_has_mobile_check"
  CHECK ("status" <> 'ACTIVE' OR "mobile" IS NOT NULL);
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_erased_has_no_mobile_check"
  CHECK ("status" <> 'ERASED' OR "mobile" IS NULL);

-- Current links only: one per account and profile, one own profile per account, and one owner per profile.
CREATE UNIQUE INDEX "profile_links_current_key" ON "profile_links"("account_id", "profile_id")
  WHERE "ended_at" IS NULL;
CREATE UNIQUE INDEX "profile_links_current_self_account_key" ON "profile_links"("account_id")
  WHERE "ended_at" IS NULL AND "relationship" = 'SELF';
CREATE UNIQUE INDEX "profile_links_current_self_profile_key" ON "profile_links"("profile_id")
  WHERE "ended_at" IS NULL AND "relationship" = 'SELF';
ALTER TABLE "profile_links" ADD CONSTRAINT "profile_links_end_check"
  CHECK (("ended_at" IS NULL) = ("end_reason" IS NULL));

-- No second payment for the same bill, booking or order while one is waiting for confirmation.
CREATE UNIQUE INDEX "payment_attempts_one_pending_key" ON "payment_attempts"("purpose", "target_id")
  WHERE "status" = 'PENDING';
ALTER TABLE "payment_attempts" ADD CONSTRAINT "payment_attempts_amount_check" CHECK ("amount_paise" > 0);
ALTER TABLE "payment_attempts" ADD CONSTRAINT "payment_attempts_paid_check"
  CHECK ("status" <> 'PAID' OR ("paid_at" IS NOT NULL AND "gateway_payment_id" IS NOT NULL));
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_amount_check" CHECK ("amount_paise" > 0);

ALTER TABLE "medications" ADD CONSTRAINT "medications_dates_check"
  CHECK ("end_date" IS NULL OR "end_date" >= "start_date");
ALTER TABLE "medications" ADD CONSTRAINT "medications_supply_check"
  CHECK ("units_per_dose" > 0 AND "units_remaining" >= 0);

-- Account security messages cannot be turned off.
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_security_check"
  CHECK ("category" <> 'ACCOUNT_SECURITY');

-- The audit log is append-only, whoever is connected.
CREATE FUNCTION "audit_log_refuse_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_log is append-only: % refused', TG_OP USING ERRCODE = 'insufficient_privilege';
END;
$$;
CREATE TRIGGER "audit_log_append_only" BEFORE UPDATE OR DELETE OR TRUNCATE ON "audit_log"
  FOR EACH STATEMENT EXECUTE FUNCTION "audit_log_refuse_change"();
