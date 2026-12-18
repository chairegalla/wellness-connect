-- DropForeignKey
ALTER TABLE "public"."profile_links" DROP CONSTRAINT "profile_links_account_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."profile_links" DROP CONSTRAINT "profile_links_profile_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."consents" DROP CONSTRAINT "consents_account_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."consents" DROP CONSTRAINT "consents_profile_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."sessions" DROP CONSTRAINT "sessions_account_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."refresh_tokens" DROP CONSTRAINT "refresh_tokens_session_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."device_tokens" DROP CONSTRAINT "device_tokens_account_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."medications" DROP CONSTRAINT "medications_profile_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."dose_logs" DROP CONSTRAINT "dose_logs_medication_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."payment_attempts" DROP CONSTRAINT "payment_attempts_account_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."payment_attempts" DROP CONSTRAINT "payment_attempts_profile_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."refunds" DROP CONSTRAINT "refunds_payment_attempt_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."notifications" DROP CONSTRAINT "notifications_account_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."notifications" DROP CONSTRAINT "notifications_profile_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."notification_preferences" DROP CONSTRAINT "notification_preferences_account_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."data_requests" DROP CONSTRAINT "data_requests_account_id_fkey";

-- DropTable
DROP TABLE "public"."accounts";

-- DropTable
DROP TABLE "public"."profiles";

-- DropTable
DROP TABLE "public"."profile_links";

-- DropTable
DROP TABLE "public"."consents";

-- DropTable
DROP TABLE "public"."sessions";

-- DropTable
DROP TABLE "public"."refresh_tokens";

-- DropTable
DROP TABLE "public"."device_tokens";

-- DropTable
DROP TABLE "public"."medications";

-- DropTable
DROP TABLE "public"."dose_logs";

-- DropTable
DROP TABLE "public"."payment_attempts";

-- DropTable
DROP TABLE "public"."refunds";

-- DropTable
DROP TABLE "public"."notifications";

-- DropTable
DROP TABLE "public"."notification_preferences";

-- DropTable
DROP TABLE "public"."data_requests";

-- DropTable
DROP TABLE "public"."audit_log";

-- DropEnum
DROP TYPE "public"."account_status";

-- DropEnum
DROP TYPE "public"."gender";

-- DropEnum
DROP TYPE "public"."relationship";

-- DropEnum
DROP TYPE "public"."link_end_reason";

-- DropEnum
DROP TYPE "public"."consent_type";

-- DropEnum
DROP TYPE "public"."platform";

-- DropEnum
DROP TYPE "public"."session_end_reason";

-- DropEnum
DROP TYPE "public"."medication_source";

-- DropEnum
DROP TYPE "public"."dose_status";

-- DropEnum
DROP TYPE "public"."payment_purpose";

-- DropEnum
DROP TYPE "public"."payment_status";

-- DropEnum
DROP TYPE "public"."refund_status";

-- DropEnum
DROP TYPE "public"."notification_category";

-- DropEnum
DROP TYPE "public"."data_request_type";

-- DropEnum
DROP TYPE "public"."data_request_status";

-- DropEnum
DROP TYPE "public"."audit_actor_type";

-- DropEnum
DROP TYPE "public"."audit_outcome";

-- Dropping the tables also drops their partial indexes, checks and trigger, but not this function.
DROP FUNCTION "audit_log_refuse_change"();
