import "server-only";
import { createDb, releaseDb } from "@/server/db/client";

/**
 * Starting and finishing an agent's run (`agent_run`). Shared by every agent
 * that runs on its own schedule.
 */

/** A run still marked "running" after this long died with its function (Vercel stops it at 300 s). */
export const STALE_RUN_MS = 6 * 60_000;
const MAX_ERROR_CHARS = 300;

/**
 * Marks dead runs failed, then starts a run unless one is live. The lock
 * makes a cron and a click at the same moment start one run, not two.
 */
export async function claimRun(agent: string): Promise<string | null> {
  const db = createDb();
  try {
    return await db.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(hashtext(${`agent:${agent}`}))) AS lock`;
        await tx.agentRun.updateMany({
          where: { agent, status: "running", startedAt: { lte: new Date(Date.now() - STALE_RUN_MS) } },
          data: { status: "error", error: "The run stopped before finishing (it ran past the time limit).", finishedAt: new Date() },
        });
        const live = await tx.agentRun.findFirst({ where: { agent, status: "running" }, select: { id: true } });
        if (live) return null;
        const id = crypto.randomUUID();
        await tx.agentRun.create({ data: { id, agent } });
        return id;
      },
      // A sleeping database can take a few seconds to wake; Prisma's default wait is 2 s.
      { maxWait: 10_000, timeout: 15_000 },
    );
  } finally {
    await releaseDb(db);
  }
}

export async function finishRun(id: string, data: { status: "ok"; result: object } | { status: "error"; error: string }): Promise<void> {
  const db = createDb();
  try {
    await db.agentRun.update({ where: { id }, data: { ...data, finishedAt: new Date() } });
  } finally {
    await releaseDb(db);
  }
}

export function runError(error: unknown, fallback = "The agent run failed."): string {
  const message = error instanceof Error ? error.message : fallback;
  return message.length > MAX_ERROR_CHARS ? `${message.slice(0, MAX_ERROR_CHARS - 1)}…` : message;
}

/** Claims, runs `work`, stores its result or failure. Never throws. */
export async function runAgent(agent: string, work: () => Promise<object>): Promise<"ok" | "error" | "skipped"> {
  let id: string | null;
  try {
    id = await claimRun(agent);
  } catch (error) {
    console.error(`Agent ${agent}: could not start a run`, error instanceof Error ? error.message : error);
    return "error";
  }
  if (!id) return "skipped";

  let outcome: { status: "ok"; result: object } | { status: "error"; error: string };
  try {
    outcome = { status: "ok", result: await work() };
  } catch (error) {
    console.error(`Agent ${agent}: run failed`, error instanceof Error ? error.message : error);
    outcome = { status: "error", error: runError(error) };
  }
  try {
    await finishRun(id, outcome);
    return outcome.status;
  } catch {
    await finishRun(id, { status: "error", error: "The run finished but its results could not be saved." }).catch(() => undefined);
    return "error";
  }
}
