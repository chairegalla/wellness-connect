-- CreateTable
CREATE TABLE "audit_archive_batches" (
    "first_id" BIGINT NOT NULL,
    "last_id" BIGINT NOT NULL,
    "file_key" TEXT NOT NULL,
    "archived_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_archive_batches_pkey" PRIMARY KEY ("first_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "audit_archive_batches_last_id_key" ON "audit_archive_batches"("last_id");
