import "server-only";
import { submissionToLead } from "@/lib/domain/submission-lead";
import { findSubmission } from "@/lib/data/submissions";
import { createDb, releaseDb } from "@/server/db/client";
import { describeError } from "@/server/log";
import { createLeadCard, deleteLeadCard, moveLeadCard } from "@/server/teamwork/lead-cards";

/** Why Teamwork failed, in words for the person: the client's messages never hold the API key. */
export function teamworkReason(error: unknown): string {
  return error instanceof Error ? error.message : "Teamwork did not answer.";
}

/**
 * Creates the lead's Teamwork card in Backlog, or puts back the card it had
 * before it was untagged. Returns a warning when Teamwork did not follow.
 * Used when a lead is tagged by hand and when it arrives through a lead form.
 */
export async function ensureLeadCard(id: string): Promise<string | undefined> {
  const db = createDb();
  try {
    const submission = await findSubmission(id);
    if (!submission?.isLead) return undefined;
    if (submission.teamworkTaskId) {
      await moveLeadCard(submission.teamworkTaskId, submission.leadColumn);
      return undefined;
    }
    const taskId = await createLeadCard(submissionToLead(submission));
    // Linked only if no card was linked meanwhile (the webhook and "Add to
    // Teamwork" at the same moment): otherwise this card is the spare one.
    const linked = await db.formSubmission.updateMany({
      where: { id, teamworkTaskId: null },
      data: { teamworkTaskId: taskId, teamworkSyncedAt: new Date() },
    });
    if (linked.count === 0) await deleteLeadCard(taskId).catch(() => undefined);
    return undefined;
  } catch (error) {
    console.error("Creating a lead's Teamwork card failed:", describeError(error));
    return `It is in Leads, but its Teamwork card could not be made: ${teamworkReason(error)} Use "Add to Teamwork" on the lead to try again.`;
  } finally {
    await releaseDb(db);
  }
}
