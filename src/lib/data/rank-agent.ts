import "server-only";
import { nextWeeklyRun } from "@/lib/domain/agent-schedule";
import { requireSessionUser } from "@/server/auth/session";
import type { RankRunResult } from "@/server/agents/rank/rules";
import { RANK_AGENT } from "@/server/agents/rank/run";
import { STALE_RUN_MS } from "@/server/agents/runs";
import { createDb, releaseDb } from "@/server/db/client";
import type { RankUpdate } from "@/server/notifications/feed";

/** The Keyword Rank Agent's page. It runs Mondays at 07:30 UTC (vercel.json). */

export interface RankAgentData {
  lastRun: { finishedAt: string; result: RankRunResult } | null;
  error: { message: string; at: string } | null;
  running: boolean;
  nextRunAt: string;
  canRun: boolean;
}

export async function getRankAgent(): Promise<RankAgentData> {
  const user = await requireSessionUser();
  return loadRankAgent(user.role);
}

/** The agent page's data for someone with `role`. Callers check the session first. */
export async function loadRankAgent(role: string): Promise<RankAgentData> {
  const db = createDb();
  try {
    const [newest, ok] = await Promise.all([
      db.agentRun.findFirst({
        where: { agent: RANK_AGENT },
        orderBy: { startedAt: "desc" },
        select: { status: true, error: true, startedAt: true, finishedAt: true },
      }),
      db.agentRun.findFirst({ where: { agent: RANK_AGENT, status: "ok" }, orderBy: { startedAt: "desc" } }),
    ]);
    return {
      lastRun: ok ? { finishedAt: (ok.finishedAt ?? ok.startedAt).toISOString(), result: ok.result as unknown as RankRunResult } : null,
      error: newest?.status === "error" ? { message: newest.error ?? "The run failed.", at: (newest.finishedAt ?? newest.startedAt).toISOString() } : null,
      running: newest?.status === "running" && Date.now() - newest.startedAt.getTime() < STALE_RUN_MS,
      nextRunAt: nextWeeklyRun(new Date(), 1, 7, 30).toISOString(),
      canRun: role === "admin",
    };
  } finally {
    await releaseDb(db);
  }
}

export const movedUp = (counts: RankRunResult["counts"]) => counts.up + counts["entered-top-10"];
export const movedDown = (counts: RankRunResult["counts"]) => counts.down + counts["left-top-10"];

/** The latest comparison since `since`, in counts, for the bell. The keyword list is not loaded. */
export async function getRankUpdate(since: Date): Promise<RankUpdate | null> {
  const db = createDb();
  try {
    const rows = await db.$queryRaw<{ id: string; finished_at: Date; counts: RankRunResult["counts"] }[]>`
      SELECT id, finished_at, result->'counts' AS counts FROM agent_run
      WHERE agent = ${RANK_AGENT} AND status = 'ok' AND finished_at >= ${since}
      ORDER BY started_at DESC LIMIT 1`;
    const row = rows[0];
    return row ? { runId: row.id, finishedAt: row.finished_at.toISOString(), up: movedUp(row.counts), down: movedDown(row.counts) } : null;
  } finally {
    await releaseDb(db);
  }
}
