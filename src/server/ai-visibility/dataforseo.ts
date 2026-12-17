import type { AiToolId } from "@/lib/domain/ai-visibility";

/**
 * Pure DataForSEO request builders and response parsers for the AI visibility
 * check. No network, no environment: tested in dataforseo.test.ts.
 *
 * - ChatGPT: the LLM Scraper, which reads chatgpt.com itself (what a buyer sees).
 * - Perplexity, Claude, Gemini: LLM Responses with web search on.
 * - Google AI: Google's AI Mode answer from the SERP API.
 */

/** Where the questions are asked from: the United States, in English. */
export const LOCATION_CODE = 2840;
export const COUNTRY = "US";
export const LANGUAGE_CODE = "en";

const LLM = "/v3/ai_optimization";

/** Used when the models list cannot be read. */
export const FALLBACK_MODEL: Partial<Record<AiToolId, string>> = {
  perplexity: "sonar",
  claude: "claude-sonnet-4-5",
  gemini: "gemini-2.5-flash",
};

/** Tools whose model is picked from DataForSEO's list: the newest of the family the free apps use. */
export const MODEL_FAMILY: Partial<Record<AiToolId, RegExp>> = {
  // Version parts are one or two digits, so dated snapshots (claude-sonnet-4-20250514) never match.
  claude: /^claude-sonnet-(\d{1,2})(?:-(\d{1,2}))?$/,
  gemini: /^gemini-(\d{1,2})(?:\.(\d{1,2}))?-flash$/,
};

export function modelsPath(tool: "claude" | "gemini"): string {
  return `${LLM}/${tool}/llm_responses/models`;
}

export interface DataForSeoRequest {
  path: string;
  body: unknown[];
}

export function requestFor(tool: AiToolId, question: string, model: string | null): DataForSeoRequest {
  switch (tool) {
    case "chatgpt":
      return {
        path: `${LLM}/chat_gpt/llm_scraper/live/advanced`,
        body: [{ keyword: question, location_code: LOCATION_CODE, language_code: LANGUAGE_CODE, force_web_search: true }],
      };
    case "perplexity":
      return {
        path: `${LLM}/perplexity/llm_responses/live`,
        body: [{ user_prompt: question, model_name: model ?? FALLBACK_MODEL.perplexity, web_search_country_iso_code: COUNTRY }],
      };
    case "claude":
      return {
        path: `${LLM}/claude/llm_responses/live`,
        body: [
          {
            user_prompt: question,
            model_name: model ?? FALLBACK_MODEL.claude,
            web_search: true,
            force_web_search: true,
            web_search_country_iso_code: COUNTRY,
          },
        ],
      };
    case "gemini":
      return {
        path: `${LLM}/gemini/llm_responses/live`,
        body: [{ user_prompt: question, model_name: model ?? FALLBACK_MODEL.gemini, web_search: true }],
      };
    case "google-ai":
      return {
        path: "/v3/serp/google/ai_mode/live/advanced",
        body: [{ keyword: question, location_code: LOCATION_CODE, language_code: LANGUAGE_CODE }],
      };
  }
}

/**
 * A plain Claude completion, used to draft the buyer questions from Search
 * Console. No web search: it answers from the prompt alone, which is both
 * cheaper and what drafting needs.
 */
export function draftRequest(prompt: string, model: string | null): DataForSeoRequest {
  return {
    path: `${LLM}/claude/llm_responses/live`,
    body: [{ user_prompt: prompt, model_name: model ?? FALLBACK_MODEL.claude, web_search: false }],
  };
}

export class DataForSeoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DataForSeoError";
  }
}

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const text = (value: unknown): string => (typeof value === "string" ? value : "");

/** The first task's first result, after checking both status codes. Throws DataForSeoError. */
export function firstResult(body: unknown): { result: Json | null; results: unknown[]; cost: number } {
  if (!isObject(body)) throw new DataForSeoError("DataForSEO sent a response that could not be read.");
  if (body.status_code !== 20000) {
    throw new DataForSeoError(`DataForSEO: ${text(body.status_message) || `error ${String(body.status_code)}`}`);
  }
  const task = list(body.tasks)[0];
  if (!isObject(task)) throw new DataForSeoError("DataForSEO returned no task.");
  if (task.status_code !== 20000) {
    throw new DataForSeoError(`DataForSEO: ${text(task.status_message) || `error ${String(task.status_code)}`}`);
  }
  const results = list(task.result);
  const cost = typeof body.cost === "number" ? body.cost : typeof task.cost === "number" ? task.cost : 0;
  return { result: isObject(results[0]) ? results[0] : null, results, cost };
}

/** Every `url` in objects under the given keys, anywhere below `node`. */
function urlsUnder(node: unknown, keys: ReadonlySet<string>, inside = false, out: string[] = []): string[] {
  if (Array.isArray(node)) {
    for (const item of node) urlsUnder(item, keys, inside, out);
  } else if (isObject(node)) {
    if (inside && typeof node.url === "string" && /^https?:\/\//i.test(node.url)) out.push(node.url);
    for (const [key, value] of Object.entries(node)) {
      if (typeof value === "object" && value !== null) urlsUnder(value, keys, inside || keys.has(key), out);
    }
  }
  return out;
}

export interface ParsedAnswer {
  text: string;
  /** Cited source URLs, in order, repeats removed. */
  sources: string[];
  model: string | null;
  cost: number;
}

const unique = (urls: string[]) => [...new Set(urls)];

/** LLM Responses: items[type=message].sections[type=text].text, cited sources in their annotations. */
function parseLlmResponse(result: Json, withSearchResults: boolean): Omit<ParsedAnswer, "cost"> {
  const parts: string[] = [];
  const sources: string[] = [];
  for (const item of list(result.items)) {
    if (!isObject(item) || (item.type !== undefined && item.type !== "message")) continue;
    for (const section of list(item.sections)) {
      if (!isObject(section) || (section.type !== undefined && section.type !== "text")) continue;
      if (text(section.text)) parts.push(text(section.text));
      for (const note of list(section.annotations)) if (isObject(note) && text(note.url)) sources.push(text(note.url));
    }
  }
  // Perplexity lists its numbered sources as search results rather than annotations.
  if (withSearchResults) for (const hit of list(result.search_results)) if (isObject(hit) && text(hit.url)) sources.push(text(hit.url));
  return { text: parts.join("\n\n"), sources: unique(sources), model: text(result.model_name) || null };
}

/** ChatGPT LLM Scraper: the whole answer as markdown, with the sources ChatGPT showed. */
function parseChatGpt(result: Json): Omit<ParsedAnswer, "cost"> {
  let answer = text(result.markdown);
  if (!answer) answer = list(result.items).map((item) => (isObject(item) ? text(item.markdown) || text(item.text) : "")).filter(Boolean).join("\n\n");
  const sources = [...list(result.sources).map((source) => (isObject(source) ? text(source.url) : "")), ...urlsUnder(result.items, new Set(["sources"]))];
  return { text: answer, sources: unique(sources.filter(Boolean)), model: text(result.model) || null };
}

/** Google AI Mode: the ai_overview item's markdown and the references cited in it. */
function parseGoogleAi(result: Json): Omit<ParsedAnswer, "cost"> {
  const overviews = list(result.items).filter((item): item is Json => isObject(item) && item.type === "ai_overview");
  const answer = overviews
    .map((item) => text(item.markdown) || list(item.items).map((part) => (isObject(part) ? text(part.markdown) || text(part.text) : "")).join("\n\n"))
    .filter(Boolean)
    .join("\n\n");
  return { text: answer, sources: unique(urlsUnder(overviews, new Set(["references"]))), model: null };
}

export function parseAnswer(tool: AiToolId, body: unknown): ParsedAnswer {
  const { result, cost } = firstResult(body);
  if (!result) {
    // Google shows no AI Mode answer for some searches; that is an answer that names no one.
    if (tool === "google-ai") return { text: "", sources: [], model: null, cost };
    throw new DataForSeoError("DataForSEO returned no answer.");
  }
  const parsed =
    tool === "chatgpt"
      ? parseChatGpt(result)
      : tool === "google-ai"
        ? parseGoogleAi(result)
        : parseLlmResponse(result, tool === "perplexity");
  // An empty reply is a failed read (or a changed response shape), not an answer that names no one.
  if (tool !== "google-ai" && !parsed.text.trim()) throw new DataForSeoError("DataForSEO returned an empty answer.");
  return { ...parsed, cost };
}

/** Version numbers from a model name, compared left to right: claude-sonnet-4-6 → [4, 6]. */
function versionOf(name: string, family: RegExp): number[] | null {
  const match = family.exec(name);
  return match ? match.slice(1).map((part) => Number(part ?? 0)) : null;
}

function compareVersions(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/**
 * The newest model of the tool's family that can search the web, from
 * DataForSEO's models list (free to read). Dated snapshots and other families
 * are skipped. Falls back to a known model when the list has none.
 */
export function pickModel(tool: "claude" | "gemini", body: unknown): string {
  const family = MODEL_FAMILY[tool]!;
  let models: unknown[] = [];
  try {
    models = firstResult(body).results;
  } catch {
    return FALLBACK_MODEL[tool]!;
  }
  let best: { name: string; version: number[] } | null = null;
  for (const model of models) {
    if (!isObject(model) || model.web_search_supported !== true) continue;
    const name = text(model.model_name);
    const version = versionOf(name, family);
    if (!version) continue;
    if (!best || compareVersions(version, best.version) > 0) best = { name, version };
  }
  return best?.name ?? FALLBACK_MODEL[tool]!;
}
