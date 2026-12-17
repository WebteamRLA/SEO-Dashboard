import "server-only";
import type { DateRange } from "@/lib/date-range";
import { buildAiVisibilityView, expectedCheckCost, readStoredResult, type AiCheckResult, type AiCheckResultV1, type AiVisibilityView, type AnswerExcerpts, type BuyerQuestion, type StoredCheck } from "@/lib/domain/ai-visibility";
import type { ISODate } from "@/lib/types";
import { getAiCheckAccess, getAiVisibilityConfig } from "@/server/ai-visibility/config";
import { STALE_RUN_MS } from "@/server/ai-visibility/jobs";
import { requireSessionUser } from "@/server/auth/session";
import { createDb, releaseDb } from "@/server/db/client";

export type { AiVisibilityView, QuestionRow, CompanyRow, CitedPage, CheckPoint, Verdict } from "@/lib/domain/ai-visibility";

/** About two years of weekly checks: enough for any period the date filter offers. */
const MAX_CHECKS = 110;

export interface CheckCharge {
  /** In USD, from the last full check; null when there is none to go by. */
  cost: number | null;
  /** Who takes the money. */
  account: "treg.to balance" | "DataForSEO account";
  /** AI tools asked, one question each. */
  tools: number;
}

export interface AiVisibilityData {
  view: AiVisibilityView;
  /** TREG_TOKEN (or the DataForSEO login) is set. */
  connected: boolean;
  running: boolean;
  /** The newest check failed after the latest good one. */
  error: { message: string; at: string } | null;
  /** When the newest check ended, well or not: the run button stops waiting once this moves. */
  lastFinishedAt: string | null;
  canRun: boolean;
  /** What "Run check now" will charge, for its warning. */
  charge: CheckCharge;
  /** Admins and managers may change the buyer questions and competitors. */
  canEditConfig: boolean;
  /** Saved questions the check on show did not ask (changed since), in tool order. */
  pendingQuestions: BuyerQuestion[];
  /** Competitors saved since the check on show, so the table has no row for them yet. */
  pendingCompetitors: string[];
  /** The competitors tracked now, in order: the ones that can be removed. */
  trackedCompetitors: string[];
  /** How many competitors are tracked, against the limit. */
  competitors: number;
}

export async function getAiVisibility(range: DateRange, today: ISODate): Promise<AiVisibilityData> {
  const user = await requireSessionUser();
  const db = createDb();
  try {
    const [rows, newest, { config }] = await Promise.all([
      db.aiVisibilityRun.findMany({
        where: { status: "ok" },
        orderBy: { startedAt: "desc" },
        take: MAX_CHECKS,
        select: { id: true, startedAt: true, result: true, cost: true },
      }),
      db.aiVisibilityRun.findMany({
        orderBy: { startedAt: "desc" },
        take: 5,
        select: { status: true, error: true, startedAt: true, finishedAt: true },
      }),
      getAiVisibilityConfig(),
    ]);

    const runs = rows
      .filter((row) => row.result !== null)
      .map((row) => ({ ...row, result: row.result as unknown as AiCheckResult | AiCheckResultV1 }));
    const checks: StoredCheck[] = runs.map((run) => ({ id: run.id, at: run.startedAt.toISOString(), result: readStoredResult(run.result) }));
    const snapshotId = buildAiVisibilityView(checks, range, today).snapshot?.id;
    const excerpts = snapshotId
      ? (((await db.aiVisibilityRun.findUnique({ where: { id: snapshotId }, select: { excerpts: true } }))?.excerpts ?? null) as AnswerExcerpts | null)
      : null;
    const view = buildAiVisibilityView(checks, range, today, () => excerpts);
    const asked = new Set(view.questions.map((question) => `${question.tool}:${question.id}`));

    // A row still "running" past the time limit died with its function; it is only marked failed by the next run.
    const isStale = (row: (typeof newest)[number]) => row.status === "running" && Date.now() - row.startedAt.getTime() >= STALE_RUN_MS;
    const ended = newest.map((row) =>
      isStale(row)
        ? { ...row, status: "error", error: "The check stopped before finishing (it ran past the time limit).", finishedAt: row.finishedAt ?? row.startedAt }
        : row,
    );
    const latestOk = rows[0]?.startedAt ?? null;
    const failed = ended.find((row) => row.status !== "running");
    const error =
      failed && failed.status === "error" && (!latestOk || failed.startedAt > latestOk)
        ? { message: failed.error ?? "The check failed.", at: (failed.finishedAt ?? failed.startedAt).toISOString() }
        : null;

    const access = getAiCheckAccess();
    return {
      view,
      connected: access !== null,
      running: ended.some((row) => row.status === "running"),
      error,
      lastFinishedAt: (failed?.finishedAt ?? null)?.toISOString() ?? null,
      canRun: user.role === "admin",
      charge: {
        cost: expectedCheckCost(runs, config.questions),
        account: access?.via === "dataforseo" ? "DataForSEO account" : "treg.to balance",
        tools: config.questions.length,
      },
      canEditConfig: user.role === "admin" || user.role === "manager",
      pendingQuestions: config.questions.filter((question) => !asked.has(`${question.tool}:${question.id}`)),
      pendingCompetitors: config.competitors.filter((company) => !view.companies.some((row) => row.name === company.name)).map((company) => company.name),
      trackedCompetitors: config.competitors.map((company) => company.name),
      competitors: config.competitors.length,
    };
  } finally {
    await releaseDb(db);
  }
}
