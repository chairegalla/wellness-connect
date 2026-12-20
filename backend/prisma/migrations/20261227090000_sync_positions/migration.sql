-- CreateTable
CREATE TABLE "sync_positions" (
    "name" TEXT NOT NULL,
    "synced_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "sync_positions_pkey" PRIMARY KEY ("name")
);
