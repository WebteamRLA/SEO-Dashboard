-- CreateTable
CREATE TABLE "ai_visibility_run" (
    "id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'running',
    "error" TEXT,
    "result" JSONB,
    "excerpts" JSONB,
    "cost" DOUBLE PRECISION,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMP(3),

    CONSTRAINT "ai_visibility_run_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ai_visibility_run_started_at_idx" ON "ai_visibility_run"("started_at");
