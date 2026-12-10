import type { PipelineStage } from "@/lib/types";

/**
 * The Leads board's columns: the same names, order and colours as the
 * "Pipeline - Business Development" board in Teamwork, so the team sees the
 * board they know. Each column belongs to a stage group, which drives the
 * counts (open, won, lost). New leads start in First Contact, so a lead there
 * is still waiting for that contact.
 */
export interface LeadColumn {
  /** Stored on the lead. Never rename an id: existing leads keep it. */
  id: string;
  name: string;
  color: string;
  stage: PipelineStage;
}

export const LEAD_COLUMNS: readonly LeadColumn[] = [
  { id: "backlog", name: "Backlog", color: "#9ca3af", stage: "new" },
  { id: "first-contact", name: "First Contact", color: "#e12d42", stage: "new" },
  { id: "scheduled-call", name: "Scheduled Call", color: "#ff7641", stage: "meeting" },
  { id: "analysis", name: "Analysis", color: "#a7acc5", stage: "meeting" },
  { id: "sent-quote", name: "Sent Quote", color: "#ffc63c", stage: "proposal" },
  { id: "followed-up-on-quote", name: "Followed Up on Quote", color: "#4ecd97", stage: "proposal" },
  { id: "sent-updated-offer", name: "Sent Updated Offer", color: "#4da2f8", stage: "proposal" },
  { id: "sent-proposal", name: "Sent Proposal", color: "#4cd5e3", stage: "proposal" },
  { id: "won", name: "WON", color: "#895ef7", stage: "won" },
  { id: "lost", name: "LOST", color: "#ff61c7", stage: "lost" },
  { id: "upsell", name: "Current Client Upsell Opportunities", color: "#bba1ff", stage: "contacted" },
  { id: "follow-up-later", name: "Follow Up Every Few Months", color: "#0b0f1f", stage: "contacted" },
];

/** Where a lead with no known column sits. */
export const DEFAULT_LEAD_COLUMN = LEAD_COLUMNS[0]!;

/** Where a new lead starts, on the dashboard and in Teamwork. */
export const NEW_LEAD_COLUMN_ID = "first-contact";

export function isLeadColumnId(value: unknown): value is string {
  return typeof value === "string" && LEAD_COLUMNS.some((column) => column.id === value);
}

/** The column for a stored id. An unknown id (a column since removed) falls back to Backlog. */
export function leadColumn(id: string | null | undefined): LeadColumn {
  return LEAD_COLUMNS.find((column) => column.id === id) ?? DEFAULT_LEAD_COLUMN;
}
