import "server-only";
import {
  AI_TOOL_IDS,
  excerptOf,
  readAnswer,
  type AiCheckResult,
  type AiToolId,
  type AiVisibilityConfig,
  type AnswerExcerpts,
  type ToolAnswer,
  type ToolRun,
} from "@/lib/domain/ai-visibility";
import { createDb, releaseDb } from "@/server/db/client";
import { describeError } from "@/server/log";
import { getAiCheckAccess, getAiVisibilityConfig, type AiCheckAccess } from "./config";
import { DataForSeoError, modelsPath, parseAnswer, pickModel, requestFor } from "./dataforseo";

/**
 * Runs the AI visibility check and stores it as an AiVisibilityRun. Called by
 * the weekly cron and by an admin's "Run check now". Never throws: a failure is
 * stored with a plain-language reason for the page to show.
 */

/** A run still marked "running" after this long died with its function: Vercel stops it at 300 s. */
export const STALE_RUN_MS = 8 * 60_000;
/**
 * Vercel stops a function after 300 seconds. No new question is asked after
 * this, so answers already in flight (up to REQUEST_TIMEOUT_MS) can finish and
 * the results be stored in time. Questions not reached are stored as not asked.
 */
const START_BUDGET_MS = 160_000;
/** DataForSEO lets a live task run up to 120 s; most answer in 10–40 s. */
const REQUEST_TIMEOUT_MS = 115_000;
/** Questions in flight per tool. DataForSEO allows 30 live tasks at once per platform. */
const CONCURRENCY = 10;
const MAX_ERROR_CHARS = 300;
const DATAFORSEO_API = "https://api.dataforseo.com";
/** treg relays DataForSEO's own paths, minus the /v3 prefix, and returns DataForSEO's answer unchanged. */
const TREG_API = "https://treg.to/call/dataforseo";
/** treg answers 429 while its DataForSEO account is at its limit of calls in progress. Nothing is billed for a 429. */
const BUSY_RETRIES = 3;
const MAX_BUSY_WAIT_MS = 15_000;

function reason(error: unknown): string {
  const message = error instanceof Error ? error.message : "The check failed.";
  return message.length > MAX_ERROR_CHARS ? `${message.slice(0, MAX_ERROR_CHARS - 1)}…` : message;
}

function urlFor(access: AiCheckAccess, path: string): string {
  return access.via === "treg" ? `${TREG_API}${path.replace(/^\/v3(?=\/)/, "")}` : `${DATAFORSEO_API}${path}`;
}

function headersFor(access: AiCheckAccess): Record<string, string> {
  if (access.via === "dataforseo") return { Authorization: `Basic ${btoa(`${access.login}:${access.password}`)}` };
  return {
    "X-Treg-Token": access.token,
    ...(access.org ? { "X-Treg-Org": access.org } : {}),
    // treg can answer a repeated question from its archive: the check needs this week's answer.
    "Cache-Control": "no-cache",
    "X-Treg-Meta": "feature=ai-visibility",
  };
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Seconds treg asks to wait after a 429, from Retry-After or the body's retry_after_s. */
function busyWaitMs(response: Response, json: unknown): number {
  const header = Number(response.headers.get("retry-after"));
  const body = typeof json === "object" && json !== null ? Number((json as { retry_after_s?: unknown }).retry_after_s) : NaN;
  const seconds = Number.isFinite(header) && header > 0 ? header : Number.isFinite(body) && body > 0 ? body : 2;
  return Math.min(seconds * 1000, MAX_BUSY_WAIT_MS);
}

/** treg's own refusal, in words: its JSON carries `detail`, `error` or `message`. */
function tregRefusal(json: unknown): string {
  if (typeof json !== "object" || json === null) return "";
  const body = json as Record<string, unknown>;
  const detail = [body.detail, body.message, body.error, body.code].find((value) => typeof value === "string" && value.trim());
  return typeof detail === "string" ? detail.trim() : "";
}

interface CallResult {
  body: unknown;
  /** What treg charged in USD (X-Treg-Cost-Micro), or null when the call went straight to DataForSEO. */
  charged: number | null;
}

async function call(access: AiCheckAccess, method: "GET" | "POST", path: string, body?: unknown, timeoutMs = REQUEST_TIMEOUT_MS): Promise<CallResult> {
  const name = access.via === "treg" ? "treg" : "DataForSEO";
  for (let attempt = 0; ; attempt++) {
    let response: Response;
    try {
      response = await fetch(urlFor(access, path), {
        method,
        headers: { ...headersFor(access), ...(body ? { "Content-Type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
        cache: "no-store",
      });
    } catch (error) {
      // Not retried: the provider may have answered and billed the call.
      if (error instanceof Error && error.name === "TimeoutError") throw new DataForSeoError(`${name} did not answer in time.`);
      throw new DataForSeoError(`Could not reach ${name}.`);
    }
    const json = await response.json().catch(() => null);

    if (access.via === "treg") {
      if (response.status === 429 && attempt < BUSY_RETRIES) {
        await wait(busyWaitMs(response, json));
        continue;
      }
      const refusal = tregRefusal(json);
      if (response.status === 401) throw new DataForSeoError("treg did not accept the login. Check TREG_TOKEN.");
      if (response.status === 402 || (response.status === 403 && /fund|balance/i.test(refusal))) {
        throw new DataForSeoError("The treg balance is out of credit. Add funds at treg.to.");
      }
      if (response.status === 400 && /org/i.test(refusal)) {
        throw new DataForSeoError("treg did not accept the login: it needs to know the team. Use a team API key, or set TREG_ORG.");
      }
      if (response.status === 429) throw new DataForSeoError("treg was too busy to take the question.");
      if (!response.ok && response.headers.get("x-treg-error")) {
        throw new DataForSeoError(`treg: ${refusal || `error ${response.status}`}`);
      }
    } else {
      if (response.status === 401) throw new DataForSeoError("DataForSEO did not accept the login. Check DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD.");
      if (response.status === 402) throw new DataForSeoError("The DataForSEO account is out of credit.");
    }
    if (!response.ok && !json) throw new DataForSeoError(`${name} returned ${response.status}.`);

    const micro = Number(response.headers.get("x-treg-cost-micro"));
    return { body: json, charged: access.via === "treg" && Number.isFinite(micro) ? micro / 1_000_000 : null };
  }
}

/** Account-wide errors that will fail every question of every tool the same way: stop asking. */
const FATAL = /did not accept the login|out of credit|insufficient|balance|access denied|not authorized/i;

/** Shared by the five tools of one check: the first account-wide error stops them all. */
interface Shared {
  fatal: string | null;
}

/**
 * Where this check starts in the question list. It moves on each week, so when
 * time runs out before every question is asked, it is not always the same
 * questions that go unanswered.
 */
function startOffset(count: number, now: number): number {
  return count === 0 ? 0 : Math.floor(now / (7 * 86_400_000)) % count;
}

async function runTool(
  tool: AiToolId,
  config: AiVisibilityConfig,
  access: AiCheckAccess,
  stopStartingAt: number,
  shared: Shared,
): Promise<{ run: ToolRun; excerpts: Record<string, string>; cost: number }> {
  let model: string | null = null;
  if (tool === "claude" || tool === "gemini") {
    model = pickModel(tool, (await call(access, "GET", modelsPath(tool), undefined, 20_000).catch(() => null))?.body ?? null);
  }

  const answers: Record<string, ToolAnswer> = {};
  const excerpts: Record<string, string> = {};
  let cost = 0;
  let next = 0;
  const count = config.questions.length;
  const offset = startOffset(count, Date.now());

  const worker = async () => {
    while (next < count && !shared.fatal && Date.now() < stopStartingAt) {
      const question = config.questions[(offset + next++) % count]!;
      const request = requestFor(tool, question.text, model);
      try {
        const response = await call(access, "POST", request.path, request.body);
        const parsed = parseAnswer(tool, response.body);
        cost += response.charged ?? parsed.cost;
        model = model ?? parsed.model;
        answers[question.id] = readAnswer(parsed.text, parsed.sources, config);
        if (parsed.text) excerpts[question.id] = excerptOf(parsed.text);
      } catch (error) {
        const message = reason(error);
        if (FATAL.test(message)) shared.fatal ??= message;
        answers[question.id] = { ok: false, error: message, brand: false, competitors: [], cited: [], sources: 0 };
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  const answered = Object.values(answers).filter((answer) => answer.ok).length;
  const firstError = Object.values(answers).find((answer) => !answer.ok)?.error;
  const unasked = count - Object.keys(answers).length;
  const run: ToolRun =
    answered === 0
      ? { status: "error", model, error: shared.fatal ?? firstError ?? "No question could be asked in time.", answers }
      : {
          status: "ok",
          model,
          answers,
          // Keep why it stopped part-way, so the page can say so.
          ...(shared.fatal && answered < count ? { error: shared.fatal } : unasked > 0 ? { error: "Time ran out before every question was asked." } : {}),
        };
  return { run, excerpts, cost };
}

/**
 * Claims the right to run: marks dead runs as failed, then creates a "running"
 * row unless one is live. A transaction-scoped advisory lock makes
 * check-then-create atomic, so a cron firing as an admin clicks starts one run.
 */
async function claim(): Promise<string | null> {
  const db = createDb();
  try {
    return await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(hashtext('ai_visibility'))) AS lock`;
      await tx.aiVisibilityRun.updateMany({
        where: { status: "running", startedAt: { lte: new Date(Date.now() - STALE_RUN_MS) } },
        data: { status: "error", error: "The check stopped before finishing (it ran past the time limit).", finishedAt: new Date() },
      });
      const live = await tx.aiVisibilityRun.findFirst({ where: { status: "running" }, select: { id: true } });
      if (live) return null;
      const id = crypto.randomUUID();
      await tx.aiVisibilityRun.create({ data: { id } });
      return id;
    });
  } finally {
    await releaseDb(db);
  }
}

type Outcome =
  | { status: "ok"; result: AiCheckResult; excerpts: AnswerExcerpts; cost: number }
  | { status: "error"; error: string; cost?: number };

/** Strings Postgres cannot store in JSONB (NUL, unpaired surrogates) are cleaned, so one odd answer cannot lose a run. */
function storable(value: unknown): object {
  return JSON.parse(
    JSON.stringify(value, (_key, item: unknown) => (typeof item === "string" ? item.replace(/\u0000/g, "").toWellFormed() : item)),
  ) as object;
}

async function finish(id: string, outcome: Outcome): Promise<void> {
  const db = createDb();
  try {
    await db.aiVisibilityRun.update({
      where: { id },
      data:
        outcome.status === "ok"
          ? { status: "ok", result: storable(outcome.result), excerpts: storable(outcome.excerpts), cost: outcome.cost, finishedAt: new Date() }
          : { status: "error", error: outcome.error, cost: outcome.cost ?? null, finishedAt: new Date() },
    });
  } finally {
    await releaseDb(db);
  }
}

async function check(stopStartingAt: number): Promise<Outcome> {
  const access = getAiCheckAccess();
  if (!access) return { status: "error", error: "The AI check is not connected yet: TREG_TOKEN is not set." };
  const { config } = await getAiVisibilityConfig();
  if (config.questions.length === 0) return { status: "error", error: "There are no buyer questions to ask. Add some under Buyer questions on the AI visibility page." };

  const shared: Shared = { fatal: null };
  const runs = await Promise.all(
    AI_TOOL_IDS.map((tool) =>
      runTool(tool, config, access, stopStartingAt, shared).catch((error: unknown) => ({
        run: { status: "error", model: null, error: reason(error), answers: {} } satisfies ToolRun,
        excerpts: {},
        cost: 0,
      })),
    ),
  );
  const cost = runs.reduce((sum, item) => sum + item.cost, 0);
  if (runs.every((item) => item.run.status === "error")) {
    return { status: "error", error: runs[0]?.run.error ?? "No AI tool could be checked.", cost };
  }
  const tools: AiCheckResult["tools"] = {};
  const excerpts: AnswerExcerpts = {};
  AI_TOOL_IDS.forEach((tool, i) => {
    tools[tool] = runs[i]!.run;
    excerpts[tool] = runs[i]!.excerpts;
  });
  return {
    status: "ok",
    result: { version: 1, brand: config.brand, competitors: config.competitors, questions: config.questions, tools },
    excerpts,
    cost,
  };
}

/** Runs one check unless one is already running. Returns what happened, for the cron's response. */
export async function runAiVisibilityCheck(): Promise<"ok" | "error" | "skipped"> {
  const stopStartingAt = Date.now() + START_BUDGET_MS;
  let id: string | null;
  try {
    id = await claim();
  } catch (error) {
    console.error("AI visibility check could not start:", describeError(error));
    return "error";
  }
  if (!id) return "skipped";

  let outcome: Outcome;
  try {
    outcome = await check(stopStartingAt);
  } catch (error) {
    outcome = { status: "error", error: reason(error) };
  }
  try {
    await finish(id, outcome);
    return outcome.status;
  } catch (error) {
    console.error("AI visibility check could not be saved:", describeError(error));
    await finish(id, { status: "error", error: "The check finished but its results could not be saved." }).catch(() => undefined);
    return "error";
  }
}
