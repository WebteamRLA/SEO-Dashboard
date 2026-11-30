-- AlterTable
ALTER TABLE "form_submission" ADD COLUMN     "teamwork_synced_at" TIMESTAMP(3),
ADD COLUMN     "teamwork_task_id" INTEGER;

-- CreateIndex
CREATE UNIQUE INDEX "form_submission_teamwork_task_id_key" ON "form_submission"("teamwork_task_id");

