"use server";

import { revalidatePath } from "next/cache";
import { DEFAULT_LEAD_COLUMN, isLeadColumnId, leadColumn } from "@/lib/domain/lead-columns";
import { teamworkCardIdOf } from "@/lib/domain/teamwork-lead-card";
import { submissionToLead } from "@/lib/domain/submission-lead";
import { findSubmission } from "@/lib/data/submissions";
import { requireSessionUser } from "@/server/auth/session";
import { createDb, releaseDb } from "@/server/db/client";
import { describeError } from "@/server/log";
import { createLeadCard, deleteLeadCard, moveLeadCard } from "@/server/teamwork/lead-cards";

/** `warning`: the dashboard change was saved, but Teamwork did not follow. */
export type LeadTagResult = { ok: true; warning?: string } | { ok: false; error: string };

const NOT_FOUND = "That submission could not be found.";

function validId(id: unknown): id is string {
  return typeof id === "string" && id.length > 0 && id.length <= 100;
}

/** Why Teamwork failed, in words for the person: the client's messages never hold the API key. */
function teamworkReason(error: unknown): string {
  return error instanceof Error ? error.message : "Teamwork did not answer.";
}

/**
 * Creates the lead's Teamwork card in Backlog, or puts back the card it had
 * before it was untagged. Returns a warning when Teamwork did not follow.
 */
async function ensureCard(id: string): Promise<string | undefined> {
  const submission = await findSubmission(id);
  if (!submission?.isLead) return undefined;
  const db = createDb();
  try {
    if (submission.teamworkTaskId) {
      await moveLeadCard(submission.teamworkTaskId, submission.leadColumn);
      return undefined;
    }
    const taskId = await createLeadCard(submissionToLead(submission));
    await db.formSubmission.update({ where: { id }, data: { teamworkTaskId: taskId, teamworkSyncedAt: new Date() } });
    return undefined;
  } catch (error) {
    console.error("Creating a lead's Teamwork card failed:", describeError(error));
    return `It is in Leads, but its Teamwork card could not be made: ${teamworkReason(error)} Use "Add to Teamwork" on the lead to try again.`;
  } finally {
    await releaseDb(db);
  }
}

/**
 * Tags a website submission as a lead, or removes the tag. Tagged submissions
 * are the Leads section, and each gets a card on the Teamwork Pipeline board;
 * removing the tag deletes that card (Teamwork keeps it in its trash). Any
 * signed-in team member may tag.
 */
export async function setSubmissionLead(id: unknown, isLead: unknown): Promise<LeadTagResult> {
  const user = await requireSessionUser();
  if (!validId(id) || typeof isLead !== "boolean") return { ok: false, error: NOT_FOUND };

  const db = createDb();
  let teamworkTaskId: number | null = null;
  try {
    const row = await db.formSubmission.findUnique({ where: { id }, select: { teamworkTaskId: true } });
    if (!row) return { ok: false, error: NOT_FOUND };
    teamworkTaskId = row.teamworkTaskId;
    await db.formSubmission.update({
      where: { id },
      data: isLead
        ? { isLead: true, leadTaggedAt: new Date(), leadTaggedBy: user.name }
        : // Tagged again later, it starts over in Backlog.
          { isLead: false, leadTaggedAt: null, leadTaggedBy: null, leadColumn: DEFAULT_LEAD_COLUMN.id, leadMovedAt: null },
    });
  } catch (error) {
    console.error("Tagging a submission failed:", describeError(error));
    return { ok: false, error: "The lead tag could not be saved. Try again." };
  } finally {
    await releaseDb(db);
  }

  let warning: string | undefined;
  if (isLead) {
    warning = await ensureCard(id);
  } else if (teamworkTaskId) {
    try {
      await deleteLeadCard(teamworkTaskId);
      const cleanup = createDb();
      try {
        await cleanup.formSubmission.update({ where: { id }, data: { teamworkTaskId: null, teamworkSyncedAt: null } });
      } finally {
        await releaseDb(cleanup);
      }
    } catch (error) {
      // The card stays linked, so tagging the lead again reuses it.
      console.error("Deleting a lead's Teamwork card failed:", describeError(error));
      warning = `It left Leads, but its Teamwork card could not be deleted: ${teamworkReason(error)} Delete it in Teamwork.`;
    }
  }

  // Leads show on Leads, Overview, Revenue and in the bell.
  revalidatePath("/", "layout");
  return { ok: true, warning };
}

/** Retries making the Teamwork card for a lead that has none. */
export async function addLeadToTeamwork(id: unknown): Promise<LeadTagResult> {
  await requireSessionUser();
  if (!validId(id)) return { ok: false, error: NOT_FOUND };
  const warning = await ensureCard(id);
  revalidatePath("/", "layout");
  return warning ? { ok: false, error: warning.replace(/ Use "Add to Teamwork".*$/, "") } : { ok: true };
}

/**
 * Moves a lead to another column on the Leads board, and its Teamwork card to
 * the column of the same name. When Teamwork refuses, the lead goes back, so
 * the two boards never disagree. Any signed-in team member may move leads.
 */
export async function moveLead(id: unknown, columnId: unknown): Promise<LeadTagResult> {
  await requireSessionUser();
  if (!validId(id)) return { ok: false, error: "That lead could not be found." };
  if (!isLeadColumnId(columnId)) return { ok: false, error: "That column does not exist." };
  const column = leadColumn(columnId);

  // A deal made by hand in Teamwork: its card is the only record, so move just the card.
  const cardId = teamworkCardIdOf(id);
  if (cardId !== null) {
    try {
      await moveLeadCard(cardId, columnId);
    } catch (error) {
      console.error("Moving a Teamwork card failed:", describeError(error));
      return { ok: false, error: `Teamwork did not move the card, so it stayed put. ${teamworkReason(error)}` };
    }
    revalidatePath("/", "layout");
    return { ok: true };
  }

  const db = createDb();
  try {
    const row = await db.formSubmission.findFirst({
      where: { id, isLead: true },
      select: { teamworkTaskId: true, leadColumn: true, leadMovedAt: true },
    });
    if (!row) return { ok: false, error: "That lead could not be found. It may have been deleted." };
    await db.formSubmission.update({ where: { id }, data: { leadColumn: columnId, leadMovedAt: new Date() } });

    if (row.teamworkTaskId) {
      try {
        await moveLeadCard(row.teamworkTaskId, columnId);
      } catch (error) {
        console.error("Moving a lead's Teamwork card failed:", describeError(error));
        await db.formSubmission.update({
          where: { id },
          data: { leadColumn: row.leadColumn, leadMovedAt: row.leadMovedAt },
        });
        return { ok: false, error: `Teamwork did not move the card, so the lead stayed put. ${teamworkReason(error)}` };
      }
    }
  } catch (error) {
    console.error("Moving a lead failed:", describeError(error));
    return { ok: false, error: `The lead could not be moved to ${column.name}. Try again.` };
  } finally {
    await releaseDb(db);
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

export type SubmissionStatus = "none" | "lead" | "spam";
const STATUSES: readonly SubmissionStatus[] = ["none", "lead", "spam"];

/**
 * Sets what a submission is, from the dropdown on Submissions: a lead (in
 * Leads, with a Teamwork card), spam (hidden, and out of Leads and Teamwork),
 * or neither. Any signed-in team member may set it.
 */
export async function setSubmissionStatus(id: unknown, status: unknown): Promise<LeadTagResult> {
  await requireSessionUser();
  if (!validId(id) || !STATUSES.includes(status as SubmissionStatus)) return { ok: false, error: NOT_FOUND };

  const db = createDb();
  try {
    const row = await db.formSubmission.findUnique({ where: { id }, select: { id: true } });
    if (!row) return { ok: false, error: NOT_FOUND };
    await db.formSubmission.update({ where: { id }, data: { spam: status === "spam" } });
  } catch (error) {
    console.error("Marking a submission failed:", describeError(error));
    return { ok: false, error: "The change could not be saved. Try again." };
  } finally {
    await releaseDb(db);
  }
  // Leads in or out, with the Teamwork card made or removed to match.
  return setSubmissionLead(id, status === "lead");
}
