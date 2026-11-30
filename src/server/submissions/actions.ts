"use server";

import { revalidatePath } from "next/cache";
import { requireSessionUser } from "@/server/auth/session";
import { createDb, releaseDb } from "@/server/db/client";
import { describeError } from "@/server/log";
import { DEFAULT_LEAD_COLUMN, isLeadColumnId, leadColumn } from "@/lib/domain/lead-columns";

export type LeadTagResult = { ok: true } | { ok: false; error: string };

/**
 * Tags a website submission as a lead, or removes the tag. Tagged submissions
 * are the Leads section. Any signed-in team member may tag.
 */
export async function setSubmissionLead(id: unknown, isLead: unknown): Promise<LeadTagResult> {
  const user = await requireSessionUser();
  if (typeof id !== "string" || id.length === 0 || id.length > 100 || typeof isLead !== "boolean") {
    return { ok: false, error: "That submission could not be found." };
  }
  const db = createDb();
  try {
    const { count } = await db.formSubmission.updateMany({
      where: { id },
      data: isLead
        ? { isLead: true, leadTaggedAt: new Date(), leadTaggedBy: user.name }
        : // Tagged again later, it starts over in Backlog.
          { isLead: false, leadTaggedAt: null, leadTaggedBy: null, leadColumn: DEFAULT_LEAD_COLUMN.id, leadMovedAt: null },
    });
    if (count === 0) return { ok: false, error: "That submission could not be found." };
  } catch (error) {
    console.error("Tagging a submission failed:", describeError(error));
    return { ok: false, error: "The lead tag could not be saved. Try again." };
  } finally {
    await releaseDb(db);
  }
  // Leads show on Leads, Overview, Revenue and in the bell.
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Moves a lead to another column on the Leads board. Any signed-in team member may move leads. */
export async function moveLead(id: unknown, columnId: unknown): Promise<LeadTagResult> {
  await requireSessionUser();
  if (typeof id !== "string" || id.length === 0 || id.length > 100) {
    return { ok: false, error: "That lead could not be found." };
  }
  if (!isLeadColumnId(columnId)) return { ok: false, error: "That column does not exist." };
  const db = createDb();
  try {
    const { count } = await db.formSubmission.updateMany({
      where: { id, isLead: true },
      data: { leadColumn: columnId, leadMovedAt: new Date() },
    });
    if (count === 0) return { ok: false, error: "That lead could not be found. It may have been untagged." };
  } catch (error) {
    console.error("Moving a lead failed:", describeError(error));
    return { ok: false, error: `The lead could not be moved to ${leadColumn(columnId).name}. Try again.` };
  } finally {
    await releaseDb(db);
  }
  revalidatePath("/", "layout");
  return { ok: true };
}
