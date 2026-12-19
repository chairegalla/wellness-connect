-- AlterTable
ALTER TABLE "profile_links" ADD COLUMN     "adult_notice_at" TIMESTAMPTZ(3),
ADD COLUMN     "member_mobile" VARCHAR(16);
