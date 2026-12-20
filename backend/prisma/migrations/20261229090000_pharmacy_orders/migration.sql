-- CreateEnum
CREATE TYPE "pharmacy_fulfilment" AS ENUM ('PICKUP', 'DELIVERY');

-- CreateEnum
CREATE TYPE "pharmacy_order_status" AS ENUM ('AWAITING_PAYMENT', 'PLACED', 'ON_HOLD', 'VERIFIED', 'PACKED', 'READY_FOR_PICKUP', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "pharmacy_cancel_reason" AS ENUM ('PATIENT', 'PHARMACY', 'NOT_PAID', 'NO_ANSWER', 'NOTHING_LEFT');

-- CreateEnum
CREATE TYPE "pharmacy_item_status" AS ENUM ('ACTIVE', 'REJECTED', 'REMOVED');

-- CreateEnum
CREATE TYPE "substitution_status" AS ENUM ('PROPOSED', 'APPROVED', 'ACCEPTED', 'DECLINED', 'WITHDRAWN');

-- CreateTable
CREATE TABLE "pharmacy_orders" (
    "id" UUID NOT NULL,
    "profile_id" UUID NOT NULL,
    "branch_id" TEXT NOT NULL,
    "fulfilment" "pharmacy_fulfilment" NOT NULL,
    "delivery_address" TEXT,
    "pincode" VARCHAR(6),
    "delivery_fee_paise" INTEGER NOT NULL DEFAULT 0,
    "prescription_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "upload_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "status" "pharmacy_order_status" NOT NULL DEFAULT 'AWAITING_PAYMENT',
    "cancel_reason" "pharmacy_cancel_reason",
    "answer_by" TIMESTAMPTZ(3),
    "pharmacy_message" TEXT,
    "pickup_code" TEXT,
    "sent_at" TIMESTAMPTZ(3),
    "his_order_id" TEXT,
    "pharmacy_updated_at" TIMESTAMPTZ(3),
    "placed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "pharmacy_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pharmacy_order_items" (
    "order_id" UUID NOT NULL,
    "medicine_id" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "generic_name" TEXT NOT NULL,
    "form" TEXT NOT NULL,
    "strength" TEXT NOT NULL,
    "pack_size" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit_price_paise" INTEGER NOT NULL,
    "prescription_required" BOOLEAN NOT NULL,
    "needs_original" BOOLEAN NOT NULL DEFAULT false,
    "status" "pharmacy_item_status" NOT NULL DEFAULT 'ACTIVE',

    CONSTRAINT "pharmacy_order_items_pkey" PRIMARY KEY ("order_id","medicine_id")
);

-- CreateTable
CREATE TABLE "pharmacy_substitutions" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "item_medicine_id" TEXT NOT NULL,
    "his_id" TEXT NOT NULL,
    "medicine_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "pack_size" TEXT NOT NULL,
    "unit_price_paise" INTEGER NOT NULL,
    "status" "substitution_status" NOT NULL DEFAULT 'PROPOSED',
    "answer_by" TIMESTAMPTZ(3) NOT NULL,
    "answered_at" TIMESTAMPTZ(3),
    "sent_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pharmacy_substitutions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prescription_uploads" (
    "id" UUID NOT NULL,
    "profile_id" UUID NOT NULL,
    "file_key" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "used_at" TIMESTAMPTZ(3),

    CONSTRAINT "prescription_uploads_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "pharmacy_orders_his_order_id_key" ON "pharmacy_orders"("his_order_id");

-- CreateIndex
CREATE INDEX "pharmacy_orders_profile_id_created_at_idx" ON "pharmacy_orders"("profile_id", "created_at");

-- CreateIndex
CREATE INDEX "pharmacy_orders_status_answer_by_idx" ON "pharmacy_orders"("status", "answer_by");

-- CreateIndex
CREATE UNIQUE INDEX "pharmacy_substitutions_his_id_key" ON "pharmacy_substitutions"("his_id");

-- CreateIndex
CREATE INDEX "pharmacy_substitutions_order_id_item_medicine_id_idx" ON "pharmacy_substitutions"("order_id", "item_medicine_id");

-- CreateIndex
CREATE INDEX "pharmacy_substitutions_status_answer_by_idx" ON "pharmacy_substitutions"("status", "answer_by");

-- CreateIndex
CREATE INDEX "prescription_uploads_profile_id_idx" ON "prescription_uploads"("profile_id");

-- CreateIndex
CREATE INDEX "prescription_uploads_used_at_created_at_idx" ON "prescription_uploads"("used_at", "created_at");

-- AddForeignKey
ALTER TABLE "pharmacy_orders" ADD CONSTRAINT "pharmacy_orders_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pharmacy_order_items" ADD CONSTRAINT "pharmacy_order_items_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "pharmacy_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pharmacy_substitutions" ADD CONSTRAINT "pharmacy_substitutions_order_id_item_medicine_id_fkey" FOREIGN KEY ("order_id", "item_medicine_id") REFERENCES "pharmacy_order_items"("order_id", "medicine_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prescription_uploads" ADD CONSTRAINT "prescription_uploads_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Rules Prisma cannot express.
ALTER TABLE "pharmacy_order_items" ADD CONSTRAINT "pharmacy_order_items_amount_check"
  CHECK ("quantity" > 0 AND "unit_price_paise" > 0);
ALTER TABLE "pharmacy_substitutions" ADD CONSTRAINT "pharmacy_substitutions_amount_check"
  CHECK ("unit_price_paise" > 0);
-- One substitute at a time for an item.
CREATE UNIQUE INDEX "pharmacy_substitutions_one_current_key"
  ON "pharmacy_substitutions"("order_id", "item_medicine_id")
  WHERE "status" IN ('PROPOSED', 'APPROVED', 'ACCEPTED');
