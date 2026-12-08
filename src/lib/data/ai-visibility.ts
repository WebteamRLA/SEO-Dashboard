import "server-only";
import type { DateRange } from "@/lib/date-range";
import { buildAiVisibilityView, MAX_QUESTIONS, type AiCheckResult, type AiVisibilityView, type AnswerExcerpts, type BuyerQuestion, type StoredCheck } from "@/lib/domain/ai-visibility";
import type { ISODate } from "@/lib/types";
import { getAiCheckAccess, getAiVisibilityConfig } from "@/server/ai-visibility/config";
import { STALE_RUN_MS } from "@/server/ai-visibility/jobs";
import { requireSessionUser } from "@/server/auth/session";
import { createDb, releaseDb } from "@/server/db/client";

export type { AiVisibilityView, QuestionRow, CompanyRow, CitedPage, CheckPoint, Verdict } from "@/lib/domain/ai-visibility";

/** About two years of weekly checks: enough for any period the date filter offers. */
const MAX_CHECKS = 110;

export interface AiVisibilityData {
  view: AiVisibilityView;
  /** TREG_TOKEN (or the DataForSEO login) is set. */
  connected: boolean;
  running: boolean;
  /** The newest check failed after the latest good one. */
  error: { message: string; at: string } | null;
  /** When the newest check ended, well or not: the run button stops waiting once this moves. */
  lastFinishedAt: string | null;
  /** Questions the next check will ask (from Settings). */
  nextQuestions: number;
  canRun: boolean;
  /** Admins and managers may add and remove buyer questions. */
  canEditQuestions: boolean;
  /** Saved questions the check on show has not asked yet (newly added), in list order. */
  pendingQuestions: BuyerQuestion[];
  /** Topics of the saved questions, in list order: the choices when adding one. */
  questionTopics: string[];
  /** The saved list is at its limit, so no question can be added. */
  questionsFull: boolean;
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
        select: { id: true, startedAt: true, result: true },
      }),
      db.aiVisibilityRun.findMany({
        orderBy: { startedAt: "desc" },
        take: 5,
        select: { status: true, error: true, startedAt: true, finishedAt: true },
      }),
      getAiVisibilityConfig(),
    ]);

    const checks: StoredCheck[] = rows
      .filter((row) => row.result !== null)
      .map((row) => ({ id: row.id, at: row.startedAt.toISOString(), result: row.result as unknown as AiCheckResult }));
    const snapshotId = buildAiVisibilityView(checks, range, today).snapshot?.id;
    const excerpts = snapshotId
      ? (((await db.aiVisibilityRun.findUnique({ where: { id: snapshotId }, select: { excerpts: true } }))?.excerpts ?? null) as AnswerExcerpts | null)
      : null;
    const view = buildAiVisibilityView(checks, range, today, () => excerpts);
    const asked = new Set(view.questions.map((question) => question.id));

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

    return {
      view,
      connected: getAiCheckAccess() !== null,
      running: ended.some((row) => row.status === "running"),
      error,
      lastFinishedAt: (failed?.finishedAt ?? null)?.toISOString() ?? null,
      nextQuestions: config.questions.length,
      canRun: user.role === "admin",
      canEditQuestions: user.role === "admin" || user.role === "manager",
      pendingQuestions: config.questions.filter((question) => !asked.has(question.id)),
      questionTopics: [...new Set(config.questions.map((question) => question.topic))],
      questionsFull: config.questions.length >= MAX_QUESTIONS,
    };
  } finally {
    await releaseDb(db);
  }
}
