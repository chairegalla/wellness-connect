-- AlterTable
ALTER TABLE "medications" ADD COLUMN "prescription_item_id" TEXT;
ALTER TABLE "medications" ADD COLUMN "units_counted_at" TIMESTAMPTZ(3);

-- A medicine of a prescription is on the list once, however often the patient adds it. Removing it
-- makes room for adding it again.
CREATE UNIQUE INDEX "medications_prescription_item_key"
  ON "medications"("profile_id", "prescription_id", "prescription_item_id") WHERE "removed_at" IS NULL;
