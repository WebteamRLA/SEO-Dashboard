-- CreateTable
CREATE TABLE "form_submission" (
    "id" TEXT NOT NULL,
    "entry_key" TEXT NOT NULL,
    "entry_id" TEXT,
    "form_name" TEXT NOT NULL,
    "submitted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "spam" BOOLEAN NOT NULL DEFAULT false,
    "name" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "message" TEXT,
    "page_url" TEXT,
    "fields" JSONB NOT NULL,
    "payload" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "form_submission_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "form_submission_entry_key_key" ON "form_submission"("entry_key");

-- CreateIndex
CREATE INDEX "form_submission_submitted_at_idx" ON "form_submission"("submitted_at");
