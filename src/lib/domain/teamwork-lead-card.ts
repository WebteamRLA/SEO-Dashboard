import type { Lead, LeadSource } from "@/lib/types";
import { DEFAULT_LEAD_COLUMN, LEAD_COLUMNS } from "./lead-columns";

/**
 * How a dashboard lead maps to its card on the Teamwork Pipeline board. Pure,
 * so it is unit-tested; the Teamwork calls live in src/server/teamwork/lead-cards.ts.
 */

/** A column on the Teamwork board. Teamwork's Backlog is not a stage: cards there have stage 0. */
export interface TeamworkStage {
  id: number;
  name: string;
}

export const TEAMWORK_BACKLOG_STAGE = 0;

/** The Teamwork tag each lead source gets, as the team tags cards by hand. */
export const SOURCE_TAG: Record<LeadSource, string | null> = {
  "Organic Search": "Organic (Search)",
  "AI Search": "Organic (AI)",
  Referral: "Referral",
  Email: "Cold Email",
  Social: "Social Media",
  Event: "Conference",
  "Paid Search": null,
  Direct: null,
  Unknown: "Unknown",
};

const normalise = (name: string) => name.trim().toLowerCase().replace(/\s+/g, " ");

/** The dashboard column for a Teamwork stage, matched by name. Null for a stage the dashboard does not have. */
export function columnIdForStage(stageId: number, stages: readonly TeamworkStage[]): string | null {
  if (stageId === TEAMWORK_BACKLOG_STAGE) return DEFAULT_LEAD_COLUMN.id;
  const stage = stages.find((entry) => entry.id === stageId);
  if (!stage) return null;
  return LEAD_COLUMNS.find((column) => normalise(column.name) === normalise(stage.name))?.id ?? null;
}

/** The Teamwork stage for a dashboard column, matched by name. Null when Teamwork has no such column. */
export function stageIdForColumn(columnId: string, stages: readonly TeamworkStage[]): number | null {
  if (columnId === DEFAULT_LEAD_COLUMN.id) return TEAMWORK_BACKLOG_STAGE;
  const column = LEAD_COLUMNS.find((entry) => entry.id === columnId);
  if (!column) return null;
  return stages.find((stage) => normalise(stage.name) === normalise(column.name))?.id ?? null;
}

/** An answer labelled as the person's website, if the form asks. */
function websiteAnswer(lead: Lead): string | null {
  return lead.submission?.fields.find((field) => /website|site url|\burl\b|domain/i.test(field.label))?.value ?? null;
}

/**
 * The card's description, in the template the team already uses on Pipeline
 * cards (Source / Contact Name / Contact Email / Website / Notes), then every
 * answer on the form so nothing has to be looked up in the dashboard.
 */
export function leadCardDescription(lead: Lead): string {
  const lines = [
    `Source: ${lead.attribution.heardFrom ?? lead.attribution.source}`,
    `Contact Name: ${lead.name}`,
    `Contact Email: ${lead.email ?? ""}`,
    `Website: ${websiteAnswer(lead) ?? ""}`,
    `Notes: ${lead.message ?? ""}`,
    "",
    `From the website form "${lead.formName ?? "Website form"}"${lead.pageUrl ? ` on ${lead.pageUrl}` : ""}, via the SEO Dashboard.`,
  ];
  const answers = lead.submission?.fields ?? [];
  if (answers.length > 0) {
    lines.push("", "Form answers:", ...answers.map((field) => `${field.label}: ${field.value}`));
  }
  return lines.join("\n");
}

/** The card's title: the company when the form names one, else the person, as cards are named by hand. */
export function leadCardTitle(lead: Lead): string {
  return (lead.company ?? lead.name).slice(0, 250);
}
