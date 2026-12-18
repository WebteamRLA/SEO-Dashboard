-- CreateTable
CREATE TABLE "site_page" (
    "url" TEXT NOT NULL,
    "title" TEXT,
    "meta_description" TEXT,
    "h1_text" TEXT,
    "h1_count" INTEGER NOT NULL,
    "noindex" BOOLEAN NOT NULL,
    "word_count" INTEGER NOT NULL,
    "terms" JSONB NOT NULL,
    "focus" JSONB,
    "read_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "site_page_pkey" PRIMARY KEY ("url")
);

-- CreateTable
CREATE TABLE "agent_finding" (
    "id" TEXT NOT NULL,
    "agent" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "detail" TEXT,
    "context" TEXT,
    "state" TEXT NOT NULL DEFAULT 'open',
    "first_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMP(3),
    "teamwork_task_id" INTEGER,
    "updated_by" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "agent_finding_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "agent_finding_agent_state_idx" ON "agent_finding"("agent", "state");

-- CreateIndex
CREATE UNIQUE INDEX "agent_finding_agent_url_type_key" ON "agent_finding"("agent", "url", "type");
