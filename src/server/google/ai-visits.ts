import { AI_SOURCE_PATTERN, isAiSource } from "./traffic-overview";
import type { Comparison, ReportWindow } from "./reports";

/**
 * Pure GA4 request and parser for the AI visibility page: visits that came
 * from AI assistants, by assistant, for the period and the one before. No
 * network, no environment: tested in ai-visits.test.ts.
 *
 * Google's own AI answers (AI Overviews, AI Mode) send visitors as ordinary
 * Google search visits, so GA4 cannot count them here.
 */

export const AI_VISIT_TOOLS = ["ChatGPT", "Perplexity", "Gemini", "Claude", "Copilot", "Other AI tools"] as const;
export type AiVisitTool = (typeof AI_VISIT_TOOLS)[number];

const TOOL_OF: [RegExp, AiVisitTool][] = [
  [/(^|\.)(chatgpt\.com|openai\.com)$|^(chatgpt|openai)$/i, "ChatGPT"],
  [/(^|\.)perplexity\.ai$|^perplexity$/i, "Perplexity"],
  [/(^|\.)(gemini|bard)\.google\.com$|^gemini$/i, "Gemini"],
  [/(^|\.)claude\.ai$|^claude$/i, "Claude"],
  [/(^|\.)(copilot\.microsoft\.com|copilot\.com|edgeservices\.bing\.com)$|^copilot$/i, "Copilot"],
];

/** The assistant a GA4 session source belongs to, or null when it is not an AI assistant. */
export function aiToolOf(source: string): AiVisitTool | null {
  if (!isAiSource(source)) return null;
  return TOOL_OF.find(([pattern]) => pattern.test(source))?.[1] ?? "Other AI tools";
}

export interface AiVisits {
  totals: Comparison<number>;
  /** Current period, most visits first; assistants with no visits are left out. */
  tools: { tool: AiVisitTool; visits: number; previous: number }[];
}

export function aiVisitsRequest(window: ReportWindow) {
  return {
    dateRanges: [
      { startDate: window.current.from, endDate: window.current.to, name: "current" },
      { startDate: window.previous.from, endDate: window.previous.to, name: "previous" },
    ],
    dimensions: [{ name: "sessionSource" }],
    metrics: [{ name: "sessions" }],
    dimensionFilter: {
      filter: { fieldName: "sessionSource", stringFilter: { matchType: "PARTIAL_REGEXP", value: AI_SOURCE_PATTERN, caseSensitive: false } },
    },
    limit: 1000,
  };
}

interface Ga4Row {
  dimensionValues?: { value?: string }[];
  metricValues?: { value?: string }[];
}

export function parseAiVisits(body: unknown): AiVisits {
  const rows = ((body as { rows?: Ga4Row[] } | null)?.rows ?? []) as Ga4Row[];
  const current = new Map<AiVisitTool, number>();
  const previous = new Map<AiVisitTool, number>();
  for (const row of rows) {
    const tool = aiToolOf(row.dimensionValues?.[0]?.value ?? "");
    if (!tool) continue;
    // With two date ranges GA4 appends a "dateRange" dimension holding the range's name.
    const target = row.dimensionValues?.[1]?.value === "previous" ? previous : current;
    target.set(tool, (target.get(tool) ?? 0) + (Number(row.metricValues?.[0]?.value ?? 0) || 0));
  }
  const sum = (map: Map<AiVisitTool, number>) => [...map.values()].reduce((a, b) => a + b, 0);
  const tools = AI_VISIT_TOOLS.map((tool) => ({ tool, visits: current.get(tool) ?? 0, previous: previous.get(tool) ?? 0 }))
    .filter((row) => row.visits > 0)
    .sort((a, b) => b.visits - a.visits || AI_VISIT_TOOLS.indexOf(a.tool) - AI_VISIT_TOOLS.indexOf(b.tool));
  return { totals: { current: sum(current), previous: sum(previous) }, tools };
}
