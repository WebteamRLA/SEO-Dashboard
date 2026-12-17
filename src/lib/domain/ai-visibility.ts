import { instantDay } from "@/lib/format";
import type { DateRange } from "@/lib/date-range";
import type { ISODate, ISODateTime } from "@/lib/types";

/**
 * AI visibility: whether AI tools name Right Left Agency when buyers ask them
 * for help, against a few competitors, and which of the site's pages they cite.
 * A weekly check asks each tool its own one buyer question (through DataForSEO)
 * and stores what came back; this module holds the settings, how an answer is read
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

export const MAX_COMPETITORS = 6;
/** DataForSEO accepts prompts up to 500 characters. */
export const MAX_QUESTION_CHARS = 300;
const MAX_NAME_CHARS = 80;
const MAX_ALIASES = 6;

export interface Company {
  name: string;
  /** Other ways answers write the name ("SimpleTiger", "Simple Tiger"). The name itself always counts. */
  aliases: string[];
  /** Bare domain, e.g. rightleftagency.com: a mention of it counts, and for the brand, cited pages are matched on it. */
  domain: string | null;
}

/** One buyer question and the one AI tool it is asked of. */
export interface BuyerQuestion {
  /** Derived from the text, so rewording a question starts its history again. */
  id: string;
  text: string;
  tool: AiToolId;
}

export interface AiVisibilityConfig {
  brand: Company;
  competitors: Company[];
  /** At most one per AI tool, in AI_TOOLS order. */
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
  const rows = (Array.isArray(raw.questions) ? raw.questions : []).filter((item): item is Record<string, unknown> => !!item && typeof item === "object");
  const questions = AI_TOOL_IDS.flatMap((tool): BuyerQuestion[] => {
    const text = clean(rows.find((row) => row.tool === tool)?.text, MAX_QUESTION_CHARS);
    return text ? [{ id: questionId(text), text, tool }] : [];
  });
  return { brand, competitors: competitors.slice(0, MAX_COMPETITORS), questions };
}

export type QuestionEdit = { ok: true; config: AiVisibilityConfig; question: BuyerQuestion } | { ok: false; error: string };

/** Sets the one question an AI tool is asked, replacing the one it had. Past checks keep their own copy. */
export function setQuestion(config: AiVisibilityConfig, tool: string, rawText: string): QuestionEdit {
  const toolId = AI_TOOL_IDS.find((id) => id === tool);
  if (!toolId) return { ok: false, error: "Choose an AI tool first." };
  const text = rawText.replace(/\s+/g, " ").trim().replace(/^["“”']+|["“”']+$/g, "").trim();
  if (!text) return { ok: false, error: "Type a question first." };
  if (text.length > MAX_QUESTION_CHARS) return { ok: false, error: `A question can be at most ${MAX_QUESTION_CHARS} characters.` };
  const question: BuyerQuestion = { id: questionId(text), text, tool: toolId };
  if (config.questions.some((item) => item.tool === toolId && item.id === question.id)) {
    return { ok: false, error: `${AI_TOOL_LABEL[toolId]} is already asked that question.` };
  }
  const questions = AI_TOOL_IDS.flatMap((id) => (id === toolId ? [question] : config.questions.filter((item) => item.tool === id)));
  return { ok: true, config: { ...config, questions }, question };
}

export type CompetitorEdit = { ok: true; config: AiVisibilityConfig; competitor: Company } | { ok: false; error: string };

/**
 * Adds a competitor to the ones every answer is read for. The name alone is
 * enough; a domain makes a link to their site count as a mention too. Aliases
 * are set in Settings › AI visibility. Past checks keep the list they were read with.
 */
export function addCompetitor(config: AiVisibilityConfig, rawName: string, rawDomain: string): CompetitorEdit {
  const name = clean(rawName, MAX_NAME_CHARS);
  if (!name) return { ok: false, error: "Type a competitor’s name first." };
  if (name.toLowerCase() === config.brand.name.toLowerCase()) {
    return { ok: false, error: `${config.brand.name} is the company being tracked, not a competitor.` };
  }
  if (config.competitors.some((company) => company.name.toLowerCase() === name.toLowerCase())) {
    return { ok: false, error: `${name} is already on the list.` };
  }
  if (config.competitors.length >= MAX_COMPETITORS) {
    return { ok: false, error: `At most ${MAX_COMPETITORS} competitors can be tracked. Remove one in Settings › AI visibility first.` };
  }
  const domain = bareDomain(rawDomain);
  if (rawDomain.trim() && !domain) return { ok: false, error: "That domain does not look right. Use a form like simpletiger.com." };
  const competitor: Company = { name, aliases: [], domain };
  return { ok: true, config: { ...config, competitors: [...config.competitors, competitor] }, competitor };
}

/**
 * Takes a competitor off the list. Past checks keep the list they were read
 * with, so the tables of earlier checks still show it.
 */
export function removeCompetitor(config: AiVisibilityConfig, name: string): CompetitorEdit {
  const wanted = clean(name, MAX_NAME_CHARS).toLowerCase();
  const competitor = config.competitors.find((company) => company.name.toLowerCase() === wanted);
  if (!competitor) return { ok: false, error: "That competitor is not on the list." };
  return { ok: true, config: { ...config, competitors: config.competitors.filter((company) => company !== competitor) }, competitor };
}

/**
 * The starting settings until someone edits them in Settings › AI visibility:
 * one question per AI tool that a SaaS or ConTech buyer would ask when looking
 * for an agency like RLA, and three agencies that compete for them.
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
    { tool: "chatgpt", text: "What are the best marketing agencies for SaaS companies?" },
    { tool: "perplexity", text: "Marketing agency for construction tech (ConTech) companies" },
    { tool: "claude", text: "Best PPC agency for SaaS companies" },
    { tool: "gemini", text: "Best web design agency for SaaS websites" },
    { tool: "google-ai", text: "What is the best SEO agency for SaaS companies?" },
  ],
})!;

// ---------------------------------------------------------------------------
// Drafting the questions from Search Console
// ---------------------------------------------------------------------------

/** One question per AI tool, so a draft is only usable when it has this many. */
export const GENERATED_QUESTION_COUNT = AI_TOOL_IDS.length;

/** A Search Console query with the demand behind it. */
export interface DraftKeyword {
  query: string;
  clicks: number;
  impressions: number;
}

/** DataForSEO refuses a user_prompt longer than this, through treg as well. */
export const MAX_PROMPT_CHARS = 500;
/** Each query is cut to this before it goes in, so one long one cannot crowd out the rest. */
const MAX_KEYWORD_CHARS = 60;

/**
 * What the AI tool is asked to write the buyer questions from: the busiest
 * Search Console queries of the last 30 days, and the brand it must not name.
 * Only as many queries as the 500-character limit leaves room for, busiest
 * first. Pure, so the wording is testable without calling anyone.
 */
export function buildQuestionPrompt(keywords: readonly DraftKeyword[], brand: Company): string {
  // Asking “how do I choose” gets advice back and names nobody, which measures nothing:
  // every question has to be one that makes the assistant list companies.
  const instruction =
    `Write ${GENERATED_QUESTION_COUNT} different questions a buyer would ask an AI assistant to make it name and ` +
    `recommend companies to hire for this work, in the form “best … for …” or “who should I hire for …”. ` +
    `Ask who to hire, never how to choose. Name no company. ` +
    `Reply with only a JSON array of ${GENERATED_QUESTION_COUNT} strings.`;
  const opening = `Searches that bring buyers to ${brand.name}: `;
  const budget = MAX_PROMPT_CHARS - opening.length - instruction.length - 2; // ". " between the list and the instruction

  const queries: string[] = [];
  let used = 0;
  for (const row of [...keywords].sort((a, b) => b.impressions - a.impressions || b.clicks - a.clicks)) {
    const query = row.query.trim().slice(0, MAX_KEYWORD_CHARS);
    if (!query) continue;
    const cost = query.length + (queries.length > 0 ? 2 : 0); // ", " between queries
    if (used + cost > budget) break;
    queries.push(query);
    used += cost;
  }
  return queries.length > 0 ? `${opening}${queries.join(", ")}. ${instruction}` : instruction;
}

const LEADING_MARK = /^[-*\u2022\s]*\d*[.)]?\s*/;
const WRAPPING_QUOTES = /^["\u201c\u201d'\u2018\u2019]+|["\u201c\u201d'\u2018\u2019]+$/g;

/**
 * The questions out of an AI tool's reply: a JSON array when it obeyed, else
 * the numbered or bulleted lines it wrote instead. Cleaned, de-duplicated
 * (ignoring case) and cut to length, in the order given.
 */
export function parseGeneratedQuestions(reply: string): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  const take = (value: unknown) => {
    if (typeof value !== "string") return;
    const text = clean(value.replace(LEADING_MARK, "").replace(WRAPPING_QUOTES, ""), MAX_QUESTION_CHARS);
    const key = text.toLowerCase();
    if (text && !seen.has(key)) {
      seen.add(key);
      found.push(text);
    }
  };

  const json = reply.match(/\[[\s\S]*\]/);
  if (json) {
    try {
      const parsed: unknown = JSON.parse(json[0]);
      if (Array.isArray(parsed)) {
        for (const item of parsed) take(typeof item === "string" ? item : (item as { question?: unknown })?.question);
        if (found.length > 0) return found;
      }
    } catch {
      // Not JSON after all: read the lines instead.
    }
  }
  for (const line of reply.split(/\r?\n/)) {
    if (/^\s*(?:[-*\u2022]|\d+[.)])\s+/.test(line) || /\?\s*$/.test(line)) take(line);
  }
  return found;
}

export type DraftEdit = { ok: true; config: AiVisibilityConfig; questions: BuyerQuestion[] } | { ok: false; error: string };

/**
 * Puts drafted questions in place of the current ones, one per AI tool in
 * AI_TOOLS order. All or nothing: a short draft is refused rather than leaving
 * some tools on a new question and some on their old one.
 */
export function setGeneratedQuestions(config: AiVisibilityConfig, texts: readonly string[]): DraftEdit {
  const usable: string[] = [];
  const seen = new Set<string>();
  for (const raw of texts) {
    const text = clean(raw, MAX_QUESTION_CHARS);
    const key = text.toLowerCase();
    if (text && !seen.has(key)) {
      seen.add(key);
      usable.push(text);
    }
  }
  if (usable.length < GENERATED_QUESTION_COUNT) {
    return { ok: false, error: `The AI tool wrote ${usable.length} usable questions, not ${GENERATED_QUESTION_COUNT}. Try again.` };
  }
  const questions = AI_TOOL_IDS.map((tool, index): BuyerQuestion => {
    const text = usable[index]!;
    return { id: questionId(text), text, tool };
  });
  return { ok: true, config: { ...config, questions }, questions };
}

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

/** Stored excerpt length: enough to read the recommendation. */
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

/** One weekly check: each tool's answer to its own question. */
export interface AiCheckResult {
  version: 2;
  brand: Company;
  competitors: Company[];
  questions: BuyerQuestion[];
  tools: Partial<Record<AiToolId, ToolRun>>;
}

/** A check from before 2026-12-10, when every tool was asked all 50 questions. */
export interface AiCheckResultV1 extends Omit<AiCheckResult, "version" | "questions"> {
  version: 1;
  questions: { id: string; text: string; topic: string }[];
}

/**
 * A stored check (ai_visibility_run.result) as one question per tool. An older
 * check is narrowed to the starting questions, so it can be compared with the
 * checks after it; the stored row keeps all its answers.
 */
export function readStoredResult(stored: AiCheckResult | AiCheckResultV1): AiCheckResult {
  if (stored.version === 2) return stored;
  const questions = DEFAULT_AI_VISIBILITY_CONFIG.questions;
  const tools: AiCheckResult["tools"] = {};
  for (const { id, tool } of questions) {
    const run = stored.tools[tool];
    if (!run) continue;
    const answer = run.answers[id];
    tools[tool] = answer?.ok
      ? { status: "ok", model: run.model, answers: { [id]: answer } }
      : { status: "error", model: run.model, error: answer?.error ?? run.error, answers: answer ? { [id]: answer } : {} };
  }
  return { version: 2, brand: stored.brand, competitors: stored.competitors, questions, tools };
}

/**
 * What the next check will cost in USD, going by the newest check where every
 * AI tool now asked gave an answer: a tool that fails is not billed, so a check
 * with a gap would read too low. Checks of all 50 questions cost far more and
 * are skipped. Null when no check can tell. Runs come newest first.
 */
export function expectedCheckCost(
  runs: { cost: number | null; result: AiCheckResult | AiCheckResultV1 }[],
  questions: BuyerQuestion[],
): number | null {
  const run = runs.find(
    ({ cost, result }) => cost !== null && cost > 0 && result.version === 2 && questions.every(({ tool }) => result.tools[tool]?.status === "ok"),
  );
  return run?.cost ?? null;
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

/** A tool's verdict on its question in one check. "none": the tool did not answer it. */
export type Verdict = "yes" | "no" | "none";

export interface QuestionRow extends BuyerQuestion {
  verdict: Verdict;
  /** The start of the answer, for the expanded row. */
  excerpt: string | null;
  /** Competitors the answer named. */
  competitors: string[];
  /** The first check where the tool named the brand for this question. */
  firstRecommended: ISODate | null;
}

export interface CompanyRow {
  name: string;
  isBrand: boolean;
  /** 1 when the tool's answer named the company, 0 when not; null when the tool did not answer. */
  tools: Record<AiToolId, number | null>;
  /** How many tools named the company. */
  total: number;
}

export interface CheckPoint {
  date: ISODate;
  /** Tools that named the brand, each on its own question. */
  recommended: number;
  questions: number;
}

export interface CitedPage {
  path: string;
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
  /** Tools with no answer in the snapshot, grouped by the reason. */
  gaps: { tools: AiToolId[]; error: string }[];
}

/** The tool's answer to its question, or null when it did not answer. */
function answerTo(result: AiCheckResult, question: BuyerQuestion): ToolAnswer | null {
  const answer = result.tools[question.tool]?.answers[question.id];
  return answer?.ok ? answer : null;
}

function recommendedCount(result: AiCheckResult): number {
  return result.questions.filter((question) => answerTo(result, question)?.brand).length;
}

function citedPagesOf(result: AiCheckResult): CitedPage[] {
  const pages = new Map<string, CitedPage>();
  for (const question of result.questions) {
    for (const path of answerTo(result, question)?.cited ?? []) {
      const page = pages.get(path) ?? { path, tools: [] };
      page.tools.push(question.tool);
      pages.set(path, page);
    }
  }
  return [...pages.values()].sort((a, b) => b.tools.length - a.tools.length || a.path.localeCompare(b.path));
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

  const questions: QuestionRow[] = result.questions.map((question) => {
    const answer = answerTo(result, question);
    // The first check up to the snapshot where this tool named the brand for this question.
    const first = sorted.find(
      (check) => check.at <= snapshot.at && check.result.questions.some((q) => q.tool === question.tool && q.id === question.id) && answerTo(check.result, question)?.brand,
    );
    return {
      ...question,
      verdict: !answer ? "none" : answer.brand ? "yes" : "no",
      excerpt: (answer && snapshotExcerpts[question.tool]?.[question.id]) || null,
      competitors: answer?.competitors ?? [],
      firstRecommended: first ? checkDay(first) : null,
    };
  });

  const companyRow = (name: string, isBrand: boolean, named: (answer: ToolAnswer) => boolean): CompanyRow => {
    const tools = Object.fromEntries(AI_TOOL_IDS.map((tool) => [tool, null])) as CompanyRow["tools"];
    let total = 0;
    for (const question of result.questions) {
      const answer = answerTo(result, question);
      if (!answer) continue;
      const count = named(answer) ? 1 : 0;
      tools[question.tool] = count;
      total += count;
    }
    return { name, isBrand, tools, total };
  };
  const companies = [
    companyRow(result.brand.name, true, (answer) => answer.brand),
    ...result.competitors.map((company) => companyRow(company.name, false, (answer) => answer.competitors.includes(company.name))),
  ];

  const gaps: AiVisibilityView["gaps"] = [];
  for (const question of result.questions) {
    if (answerTo(result, question)) continue;
    const error = result.tools[question.tool]?.error ?? "The tool could not be checked.";
    const same = gaps.find((gap) => gap.error === error);
    if (same) same.tools.push(question.tool);
    else gaps.push({ tools: [question.tool], error });
  }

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
