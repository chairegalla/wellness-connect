-- AlterTable
ALTER TABLE "payment_attempts" ADD COLUMN     "has_tax_invoice" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "deposit_notices" (
    "deposit_id" TEXT NOT NULL,
    "profile_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "deposit_notices_pkey" PRIMARY KEY ("deposit_id")
);

-- CreateIndex
CREATE INDEX "deposit_notices_profile_id_idx" ON "deposit_notices"("profile_id");

-- AddForeignKey
ALTER TABLE "deposit_notices" ADD CONSTRAINT "deposit_notices_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
