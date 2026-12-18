-- CreateTable
CREATE TABLE "agent_run" (
    "id" TEXT NOT NULL,
    "agent" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'running',
    "error" TEXT,
    "result" JSONB,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMP(3),

    CONSTRAINT "agent_run_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "broken_link" (
    "id" TEXT NOT NULL,
    "source_url" TEXT NOT NULL,
    "target_url" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "status_code" INTEGER NOT NULL,
    "problem" TEXT NOT NULL,
    "suggestion" TEXT,
    "state" TEXT NOT NULL DEFAULT 'open',
    "first_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMP(3),
    "teamwork_task_id" INTEGER,
    "updated_by" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "broken_link_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "agent_run_agent_started_at_idx" ON "agent_run"("agent", "started_at");

-- CreateIndex
CREATE INDEX "broken_link_state_idx" ON "broken_link"("state");

-- CreateIndex
CREATE UNIQUE INDEX "broken_link_source_url_target_url_key" ON "broken_link"("source_url", "target_url");
