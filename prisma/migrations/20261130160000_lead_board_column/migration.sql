-- AlterTable
ALTER TABLE "form_submission" ADD COLUMN     "lead_column" TEXT NOT NULL DEFAULT 'backlog',
ADD COLUMN     "lead_moved_at" TIMESTAMP(3);

