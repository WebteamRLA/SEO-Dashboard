import { instantDay } from "@/lib/format";
import type { DateRange } from "@/lib/date-range";
import type { ISODate, ISODateTime } from "@/lib/types";

/**
 * AI visibility: whether AI tools name Right Left Agency when buyers ask them
 * for help, against a few competitors, and which of the site's pages they cite.
 * A weekly check asks every buyer question of each tool (through DataForSEO) and
 * stores what came back; this module holds the settings, how an answer is read
 * and how stored checks become the page. Pure: tested in ai-visibility.test.ts.
 */

export const AI_TOOLS = [
  { id: "chatgpt", label: "ChatGPT" },
  { id: "perplexity", label: "Perplexity" },
  { id: "claude", label: "Claude" },
  { id: "gemini", label: "Gemini" },
  { id: "google-ai", label: "Google AI" },
] as const;

export type AiToolId = (typeof AI_TOOLS)[number]["id"];
export const AI_TOOL_IDS: readonly AiToolId[] = AI_TOOLS.map((tool) => tool.id);
export const AI_TOOL_LABEL = Object.fromEntries(AI_TOOLS.map((tool) => [tool.id, tool.label])) as Record<AiToolId, string>;

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

/** Where the settings are kept, in application_setting. */
export const AI_VISIBILITY_SETTING = "ai-visibility.config";

export const MAX_QUESTIONS = 60;
export const MAX_COMPETITORS = 6;
/** DataForSEO accepts prompts up to 500 characters. */
export const MAX_QUESTION_CHARS = 300;
const MAX_TOPIC_CHARS = 40;
const MAX_NAME_CHARS = 80;
const MAX_ALIASES = 6;

export interface Company {
  name: string;
  /** Other ways answers write the name ("SimpleTiger", "Simple Tiger"). The name itself always counts. */
  aliases: string[];
  /** Bare domain, e.g. rightleftagency.com: a mention of it counts, and for the brand, cited pages are matched on it. */
  domain: string | null;
}

export interface BuyerQuestion {
  /** Derived from the text, so a question keeps its history while only its topic changes. */
  id: string;
  text: string;
  topic: string;
}

export interface AiVisibilityConfig {
  brand: Company;
  competitors: Company[];
  questions: BuyerQuestion[];
}

/** FNV-1a: a short, stable id for a question from its text (case and spacing ignored). */
export function questionId(text: string): string {
  const key = text.trim().replace(/\s+/g, " ").toLowerCase();
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `q${(hash >>> 0).toString(36)}`;
}

const clean = (value: unknown, max: number) => (typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, max) : "");

/** "https://www.Example.com/path" → "example.com". Null when it does not look like a domain. */
export function bareDomain(value: unknown): string | null {
  const text = clean(value, 200).toLowerCase();
  if (!text) return null;
  const host = text.replace(/^[a-z]+:\/\//, "").split(/[/?#]/)[0]!.replace(/^www\./, "").replace(/:\d+$/, "");
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) ? host : null;
}

function parseCompany(value: unknown): Company | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const name = clean(raw.name, MAX_NAME_CHARS);
  if (!name) return null;
  const aliases = Array.isArray(raw.aliases) ? raw.aliases.map((alias) => clean(alias, MAX_NAME_CHARS)).filter(Boolean) : [];
  return {
    name,
    aliases: [...new Set(aliases.filter((alias) => alias !== name))].slice(0, MAX_ALIASES),
    domain: bareDomain(raw.domain),
  };
}

/** Stored or submitted settings, cleaned. Null when they cannot be read at all. */
export function parseAiVisibilityConfig(value: unknown): AiVisibilityConfig | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const brand = parseCompany(raw.brand);
  if (!brand) return null;
  const competitors: Company[] = [];
  for (const item of Array.isArray(raw.competitors) ? raw.competitors : []) {
    const company = parseCompany(item);
    if (company && company.name.toLowerCase() !== brand.name.toLowerCase() && !competitors.some((c) => c.name === company.name)) {
      competitors.push(company);
    }
  }
  const questions: BuyerQuestion[] = [];
  for (const item of Array.isArray(raw.questions) ? raw.questions : []) {
    if (!item || typeof item !== "object") continue;
    const text = clean((item as Record<string, unknown>).text, MAX_QUESTION_CHARS);
    if (!text) continue;
    const id = questionId(text);
    if (questions.some((question) => question.id === id)) continue;
    questions.push({ id, text, topic: clean((item as Record<string, unknown>).topic, MAX_TOPIC_CHARS) || "Other" });
  }
  return { brand, competitors: competitors.slice(0, MAX_COMPETITORS), questions: questions.slice(0, MAX_QUESTIONS) };
}

export type QuestionEdit = { ok: true; config: AiVisibilityConfig; question: BuyerQuestion } | { ok: false; error: string };

/** Adds one buyer question to the end of the list, under a topic ("Other" when empty). */
export function addQuestion(config: AiVisibilityConfig, rawText: string, rawTopic: string): QuestionEdit {
  const text = rawText.replace(/\s+/g, " ").trim().replace(/^["“”']+|["“”']+$/g, "").trim();
  if (!text) return { ok: false, error: "Type a question first." };
  if (text.length > MAX_QUESTION_CHARS) return { ok: false, error: `A question can be at most ${MAX_QUESTION_CHARS} characters.` };
  const id = questionId(text);
  if (config.questions.some((question) => question.id === id)) return { ok: false, error: "That question is already on the list." };
  if (config.questions.length >= MAX_QUESTIONS) {
    return { ok: false, error: `The list is full (${MAX_QUESTIONS} questions). Remove one in Settings › AI visibility first.` };
  }
  const question: BuyerQuestion = { id, text, topic: clean(rawTopic, MAX_TOPIC_CHARS) || "Other" };
  return { ok: true, config: { ...config, questions: [...config.questions, question] }, question };
}

/** Removes one buyer question; past checks keep their own copy of it. */
export function removeQuestion(config: AiVisibilityConfig, id: string): QuestionEdit {
  const question = config.questions.find((item) => item.id === id);
  if (!question) return { ok: false, error: "That question is no longer on the list." };
  if (config.questions.length === 1) return { ok: false, error: "The check needs at least one question." };
  return { ok: true, config: { ...config, questions: config.questions.filter((item) => item.id !== id) }, question };
}

const Q = (topic: string, ...texts: string[]) => texts.map((text) => ({ text, topic }));

/**
 * The starting settings until someone edits them in Settings › AI visibility:
 * the questions a SaaS, ConTech or fintech buyer would ask an AI tool when
 * looking for an agency like RLA, and three agencies that compete for them.
 */
export const DEFAULT_AI_VISIBILITY_CONFIG: AiVisibilityConfig = parseAiVisibilityConfig({
  brand: {
    name: "Right Left Agency",
    aliases: ["RightLeft Agency", "Right/Left Agency", "RightLeftAgency"],
    domain: "rightleftagency.com",
  },
  competitors: [
    { name: "Directive", aliases: ["Directive Consulting"], domain: "directiveconsulting.com" },
    { name: "SimpleTiger", aliases: ["Simple Tiger"], domain: "simpletiger.com" },
    { name: "Kalungi", aliases: [], domain: "kalungi.com" },
  ],
  questions: [
    ...Q(
      "Agencies",
      "What are the best marketing agencies for SaaS companies?",
      "Who are the top B2B SaaS marketing agencies in the US?",
      "Which digital marketing agency should a SaaS startup hire?",
      "Best growth marketing agency for a Series A SaaS company",
      "Recommend a full-funnel marketing agency for a B2B tech company",
      "Top-rated SaaS marketing agencies with real case studies",
      "Marketing agencies that specialize in B2B software",
      "Best white label marketing agency for SaaS",
      "Who can help a SaaS company get more demo requests?",
      "Alternatives to hiring an in-house marketing team for a SaaS startup",
    ),
    ...Q(
      "SEO & AI search",
      "What is the best SEO agency for SaaS companies?",
      "Who are the best B2B SaaS SEO agencies?",
      "Which agency can help my software company rank on Google?",
      "Best agency for AI search optimization (GEO) for SaaS",
      "Which agency can get my SaaS product recommended by ChatGPT?",
      "SaaS content marketing agency recommendations",
      "Best SEO company for a B2B tech startup",
      "Who offers SEO and content marketing for SaaS on a monthly retainer?",
      "Agencies that grow organic demo requests for SaaS",
      "Technical SEO agency for a SaaS website",
    ),
    ...Q(
      "Paid ads",
      "Best PPC agency for SaaS companies",
      "Who manages Google Ads for B2B SaaS companies?",
      "LinkedIn ads agency for B2B software companies",
      "Paid media agency focused on SaaS free-trial signups",
      "Agency that can lower customer acquisition cost for SaaS ads",
      "Best paid social agency for B2B tech",
      "Who can fix SaaS Google Ads that aren't producing leads?",
      "Performance marketing agency for fintech startups",
    ),
    ...Q(
      "Web & brand",
      "Best web design agency for SaaS websites",
      "Who designs B2B SaaS marketing websites that convert?",
      "SaaS website redesign agency recommendations",
      "Branding agency for a SaaS startup",
      "Agency for SaaS ad creative and product explainer design",
      "WordPress web design agency for B2B tech companies",
      "Conversion rate optimization agency for SaaS websites",
      "Who can make a complex software product easy to understand on our website?",
    ),
    ...Q(
      "Industries",
      "Marketing agency for construction tech (ConTech) companies",
      "Best SEO agency for construction software companies",
      "Who does marketing for construction SaaS startups?",
      "Fintech marketing agency recommendations",
      "B2B fintech SEO agency",
      "Marketing agency for franchise brands",
      "Lead generation agency for B2B tech companies",
      "Email marketing agency for SaaS free-trial onboarding",
    ),
    ...Q(
      "Cost",
      "How much does a SaaS marketing agency cost per month?",
      "How much does SEO for a SaaS company cost?",
      "Average monthly retainer for a B2B SaaS PPC agency",
      "Is it worth hiring a SaaS marketing agency?",
      "SaaS marketing agency vs. freelancer: which is better?",
      "How much does a SaaS website redesign cost?",
    ),
  ],
})!;

// ---------------------------------------------------------------------------
// Reading an answer
// ---------------------------------------------------------------------------

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Whether an answer names a company. Names with a space ("Right Left Agency")
 * match in any case; one-word names ("Directive", "Kalungi") only as written,
 * so the word "directive" in a sentence does not count. The domain counts in
 * any case. Whole words only: "Kalungis" does not match "Kalungi".
 */
export function mentions(text: string, company: Company): boolean {
  const names = [company.name, ...company.aliases];
  for (const name of names) {
    const pattern = new RegExp(`(^|[^\\p{L}\\p{N}_])${escape(name).replace(/ /g, "[\\s\\u00a0-]+")}(?![\\p{L}\\p{N}_])`, name.includes(" ") ? "iu" : "u");
    if (pattern.test(text)) return true;
  }
  // The domain or a subdomain of it, but not a longer domain (rightleftagency.com.au).
  if (company.domain && new RegExp(`(^|[^a-z0-9.-])([a-z0-9-]+\\.)*${escape(company.domain)}(?![a-z0-9-]|\\.[a-z0-9])`, "i").test(text)) return true;
  return false;
}

/**
 * A cited URL as a page on the brand's site ("/services/seo/"), or null when it
 * is another site. Query strings and fragments (often utm_source=chatgpt.com)
 * are dropped so one page counts once.
 */
export function ownPage(url: string, domain: string | null): string | null {
  if (!domain) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
  if (host !== domain && !host.endsWith(`.${domain}`)) return null;
  const path = parsed.pathname.replace(/\/{2,}/g, "/") || "/";
  return path === "/" ? "/" : path.endsWith("/") ? path : `${path}/`;
}

/** What one tool said to one question, as stored. */
export interface ToolAnswer {
  /** False when the question could not be asked (the tool failed or time ran out). */
  ok: boolean;
  error?: string;
  /** The answer named the brand. */
  brand: boolean;
  /** Competitors the answer named, by name. */
  competitors: string[];
  /** Pages on the brand's site the answer cited, as paths. */
  cited: string[];
  /** All sources the answer cited. */
  sources: number;
}

/** Stored excerpt length: enough to read the recommendation, small enough for 250 per check. */
export const EXCERPT_CHARS = 700;

/** Reads one answer: who it names, which of the brand's pages it cites. */
export function readAnswer(
  text: string,
  sources: readonly string[],
  config: Pick<AiVisibilityConfig, "brand" | "competitors">,
): ToolAnswer {
  const cited = [...new Set(sources.map((url) => ownPage(url, config.brand.domain)).filter((path): path is string => path !== null))];
  return {
    ok: true,
    brand: mentions(text, config.brand),
    competitors: config.competitors.filter((company) => mentions(text, company)).map((company) => company.name),
    cited,
    sources: new Set(sources).size,
  };
}

/** The start of an answer, to show why it did or did not count. */
export function excerptOf(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > EXCERPT_CHARS ? `${flat.slice(0, EXCERPT_CHARS - 1)}…` : flat;
}

/** Answer starts by tool, then question id: ai_visibility_run.excerpts. */
export type AnswerExcerpts = Partial<Record<AiToolId, Record<string, string>>>;

export interface ToolRun {
  status: "ok" | "error";
  /** The model DataForSEO ran, when it says. */
  model: string | null;
  /** Why the tool failed, or why it stopped part-way (the account ran out of credit). */
  error?: string;
  /** By question id. */
  answers: Record<string, ToolAnswer>;
}

/** One weekly check, as stored in ai_visibility_run.result. */
export interface AiCheckResult {
  version: 1;
  brand: Company;
  competitors: Company[];
  questions: BuyerQuestion[];
  tools: Partial<Record<AiToolId, ToolRun>>;
}

// ---------------------------------------------------------------------------
// From stored checks to the page
// ---------------------------------------------------------------------------

export interface StoredCheck {
  id: string;
  /** When the check started. */
  at: ISODateTime;
  result: AiCheckResult;
}

/** Each tool's verdict on one question in one check. "none": the tool did not answer it. */
export type Verdict = "yes" | "no" | "none";

export interface QuestionRow {
  id: string;
  text: string;
  topic: string;
  tools: Record<AiToolId, Verdict>;
  /** The answer start per tool, for the expanded row. */
  excerpts: Partial<Record<AiToolId, string>>;
  /** Competitors any tool named for this question. */
  competitors: string[];
  /** The first check where any tool named the brand for this question. */
  firstRecommended: ISODate | null;
  /** How many tools named the brand: sorts the list. */
  score: number;
}

export interface CompanyRow {
  name: string;
  isBrand: boolean;
  /** Questions where the tool named the company; null when the tool did not run in that check. */
  tools: Record<AiToolId, number | null>;
  /** Questions where at least one tool named the company. */
  total: number;
}

export interface CheckPoint {
  date: ISODate;
  /** Questions where at least one tool named the brand. */
  recommended: number;
  questions: number;
}

export interface CitedPage {
  path: string;
  /** Answers (question × tool) citing the page. */
  answers: number;
  tools: AiToolId[];
}

export interface AiVisibilityView {
  /** The check the tables show: the latest in the period, else the latest before it. Null before the first check. */
  snapshot: { id: string; date: ISODate; questions: number } | null;
  /** True when the snapshot is from before the period, because the period has no check. */
  snapshotBeforePeriod: boolean;
  /** The first check ever. */
  trackingSince: ISODate | null;
  /** The check the tiles compare with: the latest before the period, else the first check. */
  baseline: { date: ISODate; kind: "before-period" | "tracking-start"; recommended: number; citedPages: number } | null;
  recommended: number;
  citedPages: number;
  /** Checks inside the period, oldest first. */
  checks: CheckPoint[];
  companies: CompanyRow[];
  questions: QuestionRow[];
  pages: CitedPage[];
  /** Tools that failed in the snapshot, or answered only part of the questions. */
  gaps: { tool: AiToolId; failed: boolean; error: string | null; missing: number }[];
}

function recommendedCount(result: AiCheckResult): number {
  return result.questions.filter((question) => AI_TOOL_IDS.some((tool) => result.tools[tool]?.answers[question.id]?.brand)).length;
}

function citedPagesOf(result: AiCheckResult): CitedPage[] {
  const pages = new Map<string, CitedPage>();
  for (const tool of AI_TOOL_IDS) {
    for (const answer of Object.values(result.tools[tool]?.answers ?? {})) {
      for (const path of answer.cited) {
        const page = pages.get(path) ?? { path, answers: 0, tools: [] };
        page.answers += 1;
        if (!page.tools.includes(tool)) page.tools.push(tool);
        pages.set(path, page);
      }
    }
  }
  return [...pages.values()].sort((a, b) => b.answers - a.answers || a.path.localeCompare(b.path));
}

/** The reporting-zone day of a check. */
export const checkDay = (check: StoredCheck): ISODate => instantDay(check.at);

/**
 * The page for a period. `checks` are finished checks in any order. The tiles
 * show the snapshot against the baseline: the last check before the period, or
 * the first check when tracking started inside it.
 */
export function buildAiVisibilityView(
  checks: readonly StoredCheck[],
  range: DateRange,
  today: ISODate,
  /** The snapshot's answer starts, when loaded. */
  excerptsFor: (checkId: string) => AnswerExcerpts | null = () => null,
): AiVisibilityView {
  const sorted = [...checks].sort((a, b) => a.at.localeCompare(b.at));
  const end = range.to < today ? range.to : today;
  const inPeriod = sorted.filter((check) => checkDay(check) >= range.from && checkDay(check) <= end);
  const before = sorted.filter((check) => checkDay(check) < range.from);
  const snapshot = inPeriod.at(-1) ?? before.at(-1) ?? null;
  const base = before.at(-1) ?? sorted[0] ?? null;

  const empty: AiVisibilityView = {
    snapshot: null,
    snapshotBeforePeriod: false,
    trackingSince: sorted[0] ? checkDay(sorted[0]) : null,
    baseline: null,
    recommended: 0,
    citedPages: 0,
    checks: [],
    companies: [],
    questions: [],
    pages: [],
    gaps: [],
  };
  if (!snapshot) return empty;

  const result = snapshot.result;
  const snapshotExcerpts = excerptsFor(snapshot.id) ?? {};
  const ran = (tool: AiToolId) => result.tools[tool]?.status === "ok";

  // When each question was first recommended, over every check up to the snapshot.
  const first = new Map<string, ISODate>();
  for (const check of sorted) {
    if (check.at > snapshot.at) break;
    for (const tool of AI_TOOL_IDS) {
      for (const [id, answer] of Object.entries(check.result.tools[tool]?.answers ?? {})) {
        if (answer.brand && !first.has(id)) first.set(id, checkDay(check));
      }
    }
  }

  const questions: QuestionRow[] = result.questions.map((question) => {
    const tools = {} as Record<AiToolId, Verdict>;
    const excerpts: Partial<Record<AiToolId, string>> = {};
    const competitors = new Set<string>();
    let score = 0;
    for (const tool of AI_TOOL_IDS) {
      const answer = result.tools[tool]?.answers[question.id];
      tools[tool] = !answer?.ok ? "none" : answer.brand ? "yes" : "no";
      const excerpt = snapshotExcerpts[tool]?.[question.id];
      if (answer?.ok && excerpt) excerpts[tool] = excerpt;
      if (answer?.brand) score += 1;
      for (const name of answer?.competitors ?? []) competitors.add(name);
    }
    return {
      ...question,
      tools,
      excerpts,
      competitors: result.competitors.map((c) => c.name).filter((name) => competitors.has(name)),
      firstRecommended: first.get(question.id) ?? null,
      score,
    };
  });
  questions.sort((a, b) => b.score - a.score || a.topic.localeCompare(b.topic));

  const companyRow = (name: string, isBrand: boolean, named: (answer: ToolAnswer) => boolean): CompanyRow => {
    const tools = {} as Record<AiToolId, number | null>;
    const any = new Set<string>();
    for (const tool of AI_TOOL_IDS) {
      if (!ran(tool)) {
        tools[tool] = null;
        continue;
      }
      let count = 0;
      for (const question of result.questions) {
        const answer = result.tools[tool]!.answers[question.id];
        if (answer?.ok && named(answer)) {
          count += 1;
          any.add(question.id);
        }
      }
      tools[tool] = count;
    }
    return { name, isBrand, tools, total: any.size };
  };
  const companies = [
    companyRow(result.brand.name, true, (answer) => answer.brand),
    ...result.competitors.map((company) => companyRow(company.name, false, (answer) => answer.competitors.includes(company.name))),
  ];

  const gaps = AI_TOOL_IDS.flatMap((tool) => {
    const run = result.tools[tool];
    if (!run) return [];
    const missing = result.questions.filter((question) => !run.answers[question.id]?.ok).length;
    if (run.status === "ok" && missing === 0) return [];
    return [{ tool, failed: run.status === "error", error: run.error ?? (run.status === "error" ? "The tool could not be checked." : null), missing }];
  });

  const pages = citedPagesOf(result);
  return {
    snapshot: { id: snapshot.id, date: checkDay(snapshot), questions: result.questions.length },
    snapshotBeforePeriod: inPeriod.length === 0,
    trackingSince: empty.trackingSince,
    baseline:
      base && base.id !== snapshot.id
        ? {
            date: checkDay(base),
            kind: before.length > 0 ? "before-period" : "tracking-start",
            recommended: recommendedCount(base.result),
            citedPages: citedPagesOf(base.result).length,
          }
        : null,
    recommended: recommendedCount(result),
    citedPages: pages.length,
    checks: inPeriod.map((check) => ({
      date: checkDay(check),
      recommended: recommendedCount(check.result),
      questions: check.result.questions.length,
    })),
    companies,
    questions,
    pages,
    gaps,
  };
}
