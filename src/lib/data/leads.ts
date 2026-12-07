import "server-only";
import { cache } from "react";
import { addDays } from "@/lib/date-range";
import { submissionToLead } from "@/lib/domain/submission-lead";
import type { ISODate, Lead } from "@/lib/types";
import { describeError } from "@/server/log";
import { teamworkCardLeads, teamworkCardUrl, teamworkSite } from "@/server/teamwork/lead-cards";
import { getSubmissions } from "./submissions";

/**
 * Leads are website form submissions tagged as leads on the Submissions page,
 * plus the deals added by hand on the Teamwork Pipeline board. Tagging happens
 * on Submissions; Teamwork's own cards are read live from Teamwork.
 */

/** All leads, newest first. Shared by everything that renders in one request. Requires a signed-in user. */
export const getLeads = cache(async (): Promise<Lead[]> => {
  const [submissions, cards, site] = await Promise.all([
    getSubmissions({ leadsOnly: true }),
    teamworkCardLeads().catch((error: unknown) => {
      // Teamwork down or unset: the website leads still show.
      console.warn("Teamwork cards not read:", describeError(error));
      return [] as Lead[];
    }),
    teamworkSite(),
  ]);
  const website = submissions
    .filter((submission) => !submission.spam)
    .map((submission) => {
      const lead = submissionToLead(submission);
      if (lead.submission?.teamworkTaskId) lead.submission.teamworkUrl = teamworkCardUrl(site, lead.submission.teamworkTaskId);
      return lead;
    });
  return [...website, ...cards].sort((a, b) => (b.submittedAt ?? "").localeCompare(a.submittedAt ?? ""));
});

export async function getLead(id: string): Promise<Lead | null> {
  return (await getLeads()).find((lead) => lead.id === id) ?? null;
}

/** Leads added in the last `days` days: what the notification bell needs. */
export async function getRecentLeads(today: ISODate, days: number): Promise<Lead[]> {
  const since = `${addDays(today, -days)}T00:00:00.000Z`;
  // The bell is about new website leads; cards made in Teamwork were added by the team itself.
  return (await getLeads()).filter((lead) => lead.origin !== "teamwork" && lead.submittedAt !== null && lead.submittedAt >= since);
}
