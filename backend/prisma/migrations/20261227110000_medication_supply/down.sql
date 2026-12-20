-- DropIndex
DROP INDEX "medications_prescription_item_key";

-- AlterTable
ALTER TABLE "medications" DROP COLUMN "units_counted_at", DROP COLUMN "prescription_item_id";
