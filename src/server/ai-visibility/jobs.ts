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
import { getAiVisibilityConfig, getDataForSeoLogin, type DataForSeoLogin } from "./config";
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
const API = "https://api.dataforseo.com";

function reason(error: unknown): string {
  const message = error instanceof Error ? error.message : "The check failed.";
  return message.length > MAX_ERROR_CHARS ? `${message.slice(0, MAX_ERROR_CHARS - 1)}…` : message;
}

async function call(login: DataForSeoLogin, method: "GET" | "POST", path: string, body?: unknown, timeoutMs = REQUEST_TIMEOUT_MS): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`${API}${path}`, {
      method,
      headers: {
        Authorization: `Basic ${btoa(`${login.login}:${login.password}`)}`,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") throw new DataForSeoError("DataForSEO did not answer in time.");
    throw new DataForSeoError("Could not reach DataForSEO.");
  }
  if (response.status === 401) throw new DataForSeoError("DataForSEO did not accept the login. Check DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD.");
  if (response.status === 402) throw new DataForSeoError("The DataForSEO account is out of credit.");
  const json = await response.json().catch(() => null);
  if (!response.ok && !json) throw new DataForSeoError(`DataForSEO returned ${response.status}.`);
  return json;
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
  login: DataForSeoLogin,
  stopStartingAt: number,
  shared: Shared,
): Promise<{ run: ToolRun; excerpts: Record<string, string>; cost: number }> {
  let model: string | null = null;
  if (tool === "claude" || tool === "gemini") {
    model = pickModel(tool, await call(login, "GET", modelsPath(tool), undefined, 20_000).catch(() => null));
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
        const parsed = parseAnswer(tool, await call(login, "POST", request.path, request.body));
        cost += parsed.cost;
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
  const login = getDataForSeoLogin();
  if (!login) return { status: "error", error: "DataForSEO is not connected yet: DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD are not set." };
  const { config } = await getAiVisibilityConfig();
  if (config.questions.length === 0) return { status: "error", error: "There are no buyer questions to ask. Add some in Settings › AI visibility." };

  const shared: Shared = { fatal: null };
  const runs = await Promise.all(
    AI_TOOL_IDS.map((tool) =>
      runTool(tool, config, login, stopStartingAt, shared).catch((error: unknown) => ({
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
