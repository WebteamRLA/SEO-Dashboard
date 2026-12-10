import type { ISODate, Lead, LeadSource } from "@/lib/types";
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
    lines.push("", "Form answers:", ...answers.map((field) => `${field.label}${/[?:]$/.test(field.label) ? "" : ":"} ${field.value}`));
  }
  return lines.join("\n");
}

/** The card's title: the company when the form names one, else the person, as cards are named by hand. */
export function leadCardTitle(lead: Lead): string {
  return (lead.company ?? lead.name).slice(0, 250);
}

/** Who new leads are assigned to in Teamwork, by name: ids differ between Teamwork sites. */
export const LEAD_CARD_ASSIGNEE = "Courtney Wasserburger";

/** A person on the Pipeline project. */
export interface TeamworkPerson {
  id: number;
  firstName?: string | null;
  lastName?: string | null;
}

/** The id of the person new leads are assigned to, or null when they are not on the project. */
export function leadCardAssigneeId(people: readonly TeamworkPerson[]): number | null {
  const name = (person: TeamworkPerson) => normalise(`${person.firstName ?? ""} ${person.lastName ?? ""}`);
  return people.find((person) => name(person) === normalise(LEAD_CARD_ASSIGNEE))?.id ?? null;
}

/** A new lead's card as Teamwork's create-task call takes it: high priority, starting and due `today`. */
export function leadCardTask(lead: Lead, options: { tagId: number | null; assigneeId: number | null; today: ISODate }) {
  return {
    name: leadCardTitle(lead),
    description: leadCardDescription(lead),
    priority: "high",
    startAt: options.today,
    dueAt: options.today,
    ...(options.assigneeId ? { assignees: { userIds: [options.assigneeId] } } : {}),
    ...(options.tagId ? { tagIds: [options.tagId] } : {}),
  };
}

// ---------------------------------------------------------------- Cards made in Teamwork

/** A card on the Teamwork Pipeline board, as the dashboard reads it. */
export interface TeamworkCard {
  id: number;
  name: string;
  /** Plain text or HTML, as written in Teamwork. */
  description: string | null;
  tagNames: string[];
  /** Assignees' names. */
  owners: string[];
  createdAt: string | null;
  startDate: string | null;
  dueDate: string | null;
  /** The dashboard column the card sits in. */
  columnId: string;
}

/** The lead source for a card's tag, the reverse of SOURCE_TAG, plus tags only made by hand. */
const TAG_SOURCE = new Map<string, LeadSource>([
  ...Object.entries(SOURCE_TAG).flatMap(([source, tag]) => (tag ? [[normalise(tag), source as LeadSource] as const] : [])),
  ["client referral/upsell", "Referral"],
]);

export function sourceForTags(tagNames: readonly string[]): { source: LeadSource; tag: string | null } {
  for (const tag of tagNames) {
    const source = TAG_SOURCE.get(normalise(tag));
    if (source) return { source, tag };
  }
  return { source: "Unknown", tag: tagNames[0] ?? null };
}

/** Text of a description that may be HTML: tags out, line breaks kept. */
function plainText(text: string): string {
  return text
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"');
}

/** "Contact Email: x" lines from the template the team writes on cards (see leadCardDescription). */
export function cardDescriptionFields(description: string | null): { label: string; value: string }[] {
  if (!description) return [];
  return plainText(description)
    .split(/\r?\n/)
    .flatMap((line) => {
      const match = /^\s*([A-Za-z][A-Za-z /]{1,30}):\s*(.+?)\s*$/.exec(line);
      return match ? [{ label: match[1]!.trim(), value: match[2]! }] : [];
    });
}

/** An address, also when Teamwork stores it as a link: "[jo@x.com](mailto:jo@x.com)". */
const EMAIL = /[^\s@<>()[\]:]+@[^\s@<>()[\]]+\.[a-z]{2,}/i;

/**
 * A card made by hand in Teamwork, as a lead on the dashboard's Leads list and
 * board. Its id is "tw-<card id>", so it never clashes with a website lead.
 */
export function teamworkCardToLead(card: TeamworkCard, url: string | null): Lead {
  const fields = cardDescriptionFields(card.description);
  const answer = (pattern: RegExp) => fields.find((field) => pattern.test(field.label))?.value ?? null;
  const { source, tag } = sourceForTags(card.tagNames);
  const column = LEAD_COLUMNS.find((entry) => entry.id === card.columnId) ?? DEFAULT_LEAD_COLUMN;
  const email = answer(/email/i)?.match(EMAIL)?.[0] ?? null;
  const extra = [
    ...(card.owners.length ? [{ label: "Owner", value: card.owners.join(", ") }] : []),
    ...(card.startDate ? [{ label: "Start date", value: card.startDate.slice(0, 10) }] : []),
    ...(card.dueDate ? [{ label: "Due date", value: card.dueDate.slice(0, 10) }] : []),
    ...(card.tagNames.length ? [{ label: "Teamwork tags", value: card.tagNames.join(", ") }] : []),
  ];
  return {
    id: `tw-${card.id}`,
    origin: "teamwork",
    name: card.name.trim() || "Untitled card",
    email,
    phone: answer(/phone/i),
    company: card.name.trim() || null,
    message: answer(/^notes?$/i),
    formName: "Teamwork Pipeline",
    pageUrl: null,
    submittedAt: card.createdAt,
    attribution: { source, heardFrom: tag, medium: null, campaign: null, landingPage: null, referrer: null },
    stage: column.stage,
    dealValue: null,
    pipelineNote: null,
    wonOn: null,
    payments: [],
    assigneeId: null,
    spamFilteredBy: null,
    notes: [],
    activity: [],
    submission: {
      fields: [...fields, ...extra],
      taggedBy: card.owners.length ? `Teamwork · ${card.owners.join(", ")}` : "Teamwork",
      taggedAt: null,
      columnId: column.id,
      teamworkTaskId: card.id,
      teamworkUrl: url,
    },
  };
}

/** The Teamwork card id in a dashboard lead id made by teamworkCardToLead, else null. */
export function teamworkCardIdOf(leadId: string): number | null {
  const match = /^tw-(\d{1,12})$/.exec(leadId);
  return match ? Number(match[1]) : null;
}
