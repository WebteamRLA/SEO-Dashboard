import "server-only";
import { cache } from "react";
import { addDays } from "@/lib/date-range";
import { submissionToLead } from "@/lib/domain/submission-lead";
import type { ISODate, Lead } from "@/lib/types";
import { teamworkCardUrl } from "@/server/teamwork/lead-cards";
import { getSubmissions } from "./submissions";

/**
 * Leads are website form submissions tagged as leads on the Submissions page.
 * Tagging (and untagging) happens there; the Leads section only reads them.
 */

/** All leads, newest first. Shared by everything that renders in one request. Requires a signed-in user. */
export const getLeads = cache(async (): Promise<Lead[]> => {
  const submissions = await getSubmissions({ leadsOnly: true });
  return submissions
    .filter((submission) => !submission.spam)
    .map((submission) => {
      const lead = submissionToLead(submission);
      if (lead.submission?.teamworkTaskId) lead.submission.teamworkUrl = teamworkCardUrl(lead.submission.teamworkTaskId);
      return lead;
    });
});

export async function getLead(id: string): Promise<Lead | null> {
  return (await getLeads()).find((lead) => lead.id === id) ?? null;
}

/** Leads added in the last `days` days: what the notification bell needs. */
export async function getRecentLeads(today: ISODate, days: number): Promise<Lead[]> {
  const since = `${addDays(today, -days)}T00:00:00.000Z`;
  return (await getLeads()).filter((lead) => lead.submittedAt !== null && lead.submittedAt >= since);
}
