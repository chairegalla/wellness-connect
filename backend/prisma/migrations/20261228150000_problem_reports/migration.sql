-- CreateTable
CREATE TABLE "problem_reports" (
    "id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "reference" VARCHAR(12) NOT NULL,
    "topic" VARCHAR(20) NOT NULL,
    "kind" VARCHAR(20) NOT NULL,
    "app_version" VARCHAR(20) NOT NULL,
    "device_model" VARCHAR(100) NOT NULL,
    "platform" "platform" NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "problem_reports_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "problem_reports_reference_key" ON "problem_reports"("reference");

-- CreateIndex
CREATE INDEX "problem_reports_account_id_idx" ON "problem_reports"("account_id");

-- AddForeignKey
ALTER TABLE "problem_reports" ADD CONSTRAINT "problem_reports_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
