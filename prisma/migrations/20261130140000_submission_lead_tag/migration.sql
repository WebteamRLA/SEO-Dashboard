-- AlterTable
ALTER TABLE "form_submission" ADD COLUMN     "is_lead" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "lead_tagged_at" TIMESTAMP(3),
ADD COLUMN     "lead_tagged_by" TEXT;

-- CreateIndex
CREATE INDEX "form_submission_is_lead_idx" ON "form_submission"("is_lead");

