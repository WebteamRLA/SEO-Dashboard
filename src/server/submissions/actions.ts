"use server";

import { revalidatePath } from "next/cache";
import { requireSessionUser } from "@/server/auth/session";
import { createDb, releaseDb } from "@/server/db/client";
import { describeError } from "@/server/log";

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
        : { isLead: false, leadTaggedAt: null, leadTaggedBy: null },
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
