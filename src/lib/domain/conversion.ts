import { isWithin, type DateRange } from "@/lib/date-range";
import { LEAD_COLUMNS, leadColumn, type LeadColumn } from "@/lib/domain/lead-columns";
import { heardFromAnswer, sourceForAnswer } from "@/lib/domain/submission-lead";
import type { FormSubmission, ISODate, LeadSource, PipelineStage } from "@/lib/types";

/**
 * How the period's website submissions turned into leads and won deals, from
 * the dashboard's own records: Submissions, the lead tag and the Leads board.
 * Spam is left out of every step. Pure: tested in conversion.test.ts.
 */

export interface FunnelStep {
  id: "submissions" | "leads" | "contacted" | "quoted" | "won";
  label: string;
  /** What the step means, in a few words. */
  hint: string;
  count: number;
}

export interface StageCount {
  column: LeadColumn;
  count: number;
}

export interface SourceConversion {
  /** From the "How did you find us?" answer. */
  source: LeadSource;
  submissions: number;
  leads: number;
  won: number;
}

export interface Conversion {
  submissions: number;
  spam: number;
  leads: number;
  /** Still being worked: past First Contact, not won or lost. */
  inProgress: number;
  won: number;
  lost: number;
  /** Each step counts the submissions that got at least that far. */
  steps: FunnelStep[];
  /** Leads on each column of the Leads board, in board order. */
  stages: StageCount[];
  /** Submissions, leads and won deals for each answer to "How did you find us?", most submissions first. */
  bySource: SourceConversion[];
}

/** How far each stage group has got along the way to a deal. */
const REACHED: Record<PipelineStage, { contacted: boolean; quoted: boolean }> = {
  new: { contacted: false, quoted: false },
  contacted: { contacted: true, quoted: false },
  meeting: { contacted: true, quoted: false },
  proposal: { contacted: true, quoted: true },
  won: { contacted: true, quoted: true },
  // A lost lead got at least a first contact; whether a quote went out is not recorded.
  lost: { contacted: true, quoted: false },
  spam: { contacted: false, quoted: false },
};

export function conversionFor(submissions: readonly FormSubmission[], range: DateRange): Conversion {
  const inPeriod = submissions.filter((submission) => isWithin(submission.submittedAt, range));
  const real = inPeriod.filter((submission) => submission.isLead || !submission.spam);
  const leads = real.filter((submission) => submission.isLead);
  const stageOf = (submission: FormSubmission) => leadColumn(submission.leadColumn).stage;

  const won = leads.filter((lead) => stageOf(lead) === "won").length;
  const lost = leads.filter((lead) => stageOf(lead) === "lost").length;
  const contacted = leads.filter((lead) => REACHED[stageOf(lead)].contacted).length;
  const quoted = leads.filter((lead) => REACHED[stageOf(lead)].quoted).length;
  const inProgress = leads.filter((lead) => !["new", "won", "lost"].includes(stageOf(lead))).length;

  return {
    submissions: real.length,
    spam: inPeriod.length - real.length,
    leads: leads.length,
    inProgress,
    won,
    lost,
    steps: [
      { id: "submissions", label: "Submissions", hint: "Forms sent from the website, spam left out", count: real.length },
      { id: "leads", label: "Became leads", hint: "Tagged as a lead on Submissions", count: leads.length },
      { id: "contacted", label: "Contacted", hint: "Moved past First Contact on the Leads board", count: contacted },
      { id: "quoted", label: "Quote or proposal sent", hint: "Reached a quote, offer or proposal column", count: quoted },
      { id: "won", label: "Won", hint: "In the WON column", count: won },
    ],
    stages: LEAD_COLUMNS.map((column) => ({
      column,
      count: leads.filter((lead) => leadColumn(lead.leadColumn).id === column.id).length,
    })).filter((stage) => stage.count > 0),
    bySource: bySource(real),
  };
}

function bySource(real: readonly FormSubmission[]): SourceConversion[] {
  const rows = new Map<LeadSource, SourceConversion>();
  for (const submission of real) {
    const source = sourceForAnswer(heardFromAnswer(submission.fields));
    const row = rows.get(source) ?? { source, submissions: 0, leads: 0, won: 0 };
    row.submissions += 1;
    if (submission.isLead) {
      row.leads += 1;
      if (leadColumn(submission.leadColumn).stage === "won") row.won += 1;
    }
    rows.set(source, row);
  }
  return [...rows.values()].sort((a, b) => b.submissions - a.submissions || b.leads - a.leads || a.source.localeCompare(b.source));
}

export interface WaitingLead {
  id: string;
  name: string;
  formName: string;
  source: LeadSource;
  /** When it became a lead (or arrived, for leads tagged before that was recorded). */
  since: string;
  days: number;
}

/** A lead untouched in Backlog or First Contact for this many whole days needs a first contact. */
export const WAITING_DAYS = 3;

const DAY_MS = 86_400_000;

/**
 * Leads still in Backlog or First Contact for WAITING_DAYS or more, longest wait first. Not
 * limited to the period: a lead waiting since last month still needs a call.
 */
export function waitingLeads(submissions: readonly FormSubmission[], today: ISODate): WaitingLead[] {
  const todayMs = Date.parse(`${today}T00:00:00Z`);
  return submissions
    .filter((submission) => submission.isLead && leadColumn(submission.leadColumn).stage === "new")
    .flatMap((submission) => {
      const since = submission.leadTaggedAt ?? submission.submittedAt;
      if (!since) return [];
      const days = Math.floor((todayMs - Date.parse(`${since.slice(0, 10)}T00:00:00Z`)) / DAY_MS);
      if (days < WAITING_DAYS) return [];
      return [
        {
          id: submission.id,
          name: submission.name ?? submission.email ?? "No name given",
          formName: submission.formName,
          source: sourceForAnswer(heardFromAnswer(submission.fields)),
          since,
          days,
        },
      ];
    })
    .sort((a, b) => b.days - a.days || a.name.localeCompare(b.name));
}

/** Whole-number percent of `part` in `whole`, or null when there is nothing to divide by. */
export function percentOf(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part / whole) * 100) : null;
}
