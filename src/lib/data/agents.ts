import "server-only";
import { requireSessionUser } from "@/server/auth/session";
import { BROKEN_LINK_AGENT, STALE_RUN_MS } from "@/server/agents/broken-links/run";
import type { BrokenLinkRunResult, FindingState, LinkKind } from "@/server/agents/broken-links/types";
import { RANK_AGENT } from "@/server/agents/rank/run";
import { createDb, releaseDb } from "@/server/db/client";
import { teamworkCardUrl, teamworkSite } from "@/server/teamwork/lead-cards";
import { getRankUpdate } from "@/lib/data/rank-agent";
import { nextDailyRun } from "@/lib/domain/agent-schedule";
import { formatNumber } from "@/lib/format";

export type { BrokenLinkRunResult, FindingState, LinkKind } from "@/server/agents/broken-links/types";

/** The Broken Link Agent runs daily at this hour, UTC (vercel.json). */
export const BROKEN_LINK_RUN_HOUR_UTC = 6;
/** Fixed and dismissed findings older than this are not shown. */
const CLOSED_WINDOW_MS = 90 * 86_400_000;
const MAX_CLOSED = 200;

export interface BrokenLinkFinding {
  id: string;
  sourceUrl: string;
  targetUrl: string;
  kind: LinkKind;
  statusCode: number;
  problem: string;
  suggestion: string | null;
  state: FindingState;
  firstSeenAt: string;
  lastSeenAt: string;
  resolvedAt: string | null;
  /** Who changed it by hand; null when the agent did. */
  updatedBy: string | null;
  teamworkUrl: string | null;
}

export interface BrokenLinkAgentData {
  /** The latest finished run, without its page list. */
  lastRun: { finishedAt: string; result: Omit<BrokenLinkRunResult, "readPages"> } | null;
  /** The newest run failed after the last good one. */
  error: { message: string; at: string } | null;
  running: boolean;
  nextRunAt: string;
  findings: BrokenLinkFinding[];
  /** Fixed in the last 30 days. */
  fixedRecently: number;
  canReview: boolean;
  canRun: boolean;
}

const STATES = new Set<string>(["open", "sent", "dismissed", "fixed"]);

/** The run summary for the browser: the page list stays on the server. */
function withoutPages(result: BrokenLinkRunResult): Omit<BrokenLinkRunResult, "readPages"> {
  return {
    pagesInSitemap: result.pagesInSitemap,
    pagesRead: result.pagesRead,
    internalChecked: result.internalChecked,
    externalChecked: result.externalChecked,
    notChecked: result.notChecked,
    found: result.found,
    newFound: result.newFound,
    fixed: result.fixed,
    complete: result.complete,
  };
}

export async function getBrokenLinkAgent(): Promise<BrokenLinkAgentData> {
  const user = await requireSessionUser();
  return loadBrokenLinkAgent(user.role);
}

/** The agent page's data for someone with `role`. Callers check the session first. */
export async function loadBrokenLinkAgent(role: string): Promise<BrokenLinkAgentData> {
  const db = createDb();
  try {
    const closedSince = new Date(Date.now() - CLOSED_WINDOW_MS);
    const [runs, active, closed, site] = await Promise.all([
      db.agentRun.findMany({
        where: { agent: BROKEN_LINK_AGENT },
        orderBy: { startedAt: "desc" },
        take: 10,
        select: { id: true, status: true, error: true, startedAt: true, finishedAt: true },
      }),
      db.brokenLink.findMany({ where: { state: { in: ["open", "sent"] } }, orderBy: [{ firstSeenAt: "desc" }, { sourceUrl: "asc" }] }),
      db.brokenLink.findMany({
        where: { state: { in: ["fixed", "dismissed"] }, resolvedAt: { gte: closedSince } },
        orderBy: { resolvedAt: "desc" },
        take: MAX_CLOSED,
      }),
      teamworkSite(),
    ]);
    const ok = runs.find((run) => run.status === "ok");
    const newest = runs[0];
    const failed = newest && newest.status === "error" && (!ok || newest.startedAt > ok.startedAt) ? newest : null;
    const okResult = ok ? ((await db.agentRun.findUnique({ where: { id: ok.id }, select: { result: true } }))?.result as BrokenLinkRunResult | null) : null;

    const monthAgo = Date.now() - 30 * 86_400_000;
    const findings: BrokenLinkFinding[] = [...active, ...closed].map((row) => ({
      id: row.id,
      sourceUrl: row.sourceUrl,
      targetUrl: row.targetUrl,
      kind: row.kind === "internal" ? "internal" : "external",
      statusCode: row.statusCode,
      problem: row.problem,
      suggestion: row.suggestion,
      state: (STATES.has(row.state) ? row.state : "open") as FindingState,
      firstSeenAt: row.firstSeenAt.toISOString(),
      lastSeenAt: row.lastSeenAt.toISOString(),
      resolvedAt: row.resolvedAt?.toISOString() ?? null,
      updatedBy: row.updatedBy,
      teamworkUrl: row.teamworkTaskId ? teamworkCardUrl(site, row.teamworkTaskId) : null,
    }));

    return {
      lastRun: ok && okResult ? { finishedAt: (ok.finishedAt ?? ok.startedAt).toISOString(), result: withoutPages(okResult) } : null,
      error: failed ? { message: failed.error ?? "The run failed.", at: (failed.finishedAt ?? failed.startedAt).toISOString() } : null,
      running: runs.some((run) => run.status === "running" && Date.now() - run.startedAt.getTime() < STALE_RUN_MS),
      nextRunAt: nextDailyRun(new Date(), BROKEN_LINK_RUN_HOUR_UTC).toISOString(),
      findings,
      fixedRecently: closed.filter((row) => row.state === "fixed" && row.resolvedAt && row.resolvedAt.getTime() >= monthAgo).length,
      canReview: role === "admin" || role === "manager",
      canRun: role === "admin",
    };
  } finally {
    await releaseDb(db);
  }
}

/** What the AI Agents grid shows for agents that run: the headline count and the last run. */
export interface AgentLiveSummary {
  /** "6 open", "12 up · 9 down". */
  headline: string;
  /** There is something to look at. */
  active: boolean;
  lastRunAt: string | null;
}

export async function getAgentLiveSummaries(): Promise<Partial<Record<string, AgentLiveSummary>>> {
  await requireSessionUser();
  return loadAgentLiveSummaries();
}

export async function loadAgentLiveSummaries(): Promise<Partial<Record<string, AgentLiveSummary>>> {
  const db = createDb();
  try {
    const [openLinks, openFindings, runs, ranks] = await Promise.all([
      db.brokenLink.count({ where: { state: "open" } }),
      db.agentFinding.groupBy({ by: ["agent"], where: { state: "open" }, _count: true }),
      db.agentRun.groupBy({ by: ["agent"], where: { status: "ok" }, _max: { finishedAt: true } }),
      getRankUpdate(new Date(0)),
    ]);
    const lastRun = new Map(runs.map((run) => [run.agent, run._max.finishedAt?.toISOString() ?? null]));
    const findings = (agent: string, open: number): AgentLiveSummary => ({
      headline: open > 0 ? `${formatNumber(open)} open` : "None open",
      active: open > 0,
      lastRunAt: lastRun.get(agent) ?? null,
    });
    const openIn = (agent: string) => openFindings.find((row) => row.agent === agent)?._count ?? 0;
    return {
      [BROKEN_LINK_AGENT]: findings(BROKEN_LINK_AGENT, openLinks),
      "meta-tags": findings("meta-tags", openIn("meta-tags")),
      "keyword-density": findings("keyword-density", openIn("keyword-density")),
      [RANK_AGENT]: {
        headline: ranks ? `${formatNumber(ranks.up)} up · ${formatNumber(ranks.down)} down` : "",
        active: ranks !== null && ranks.up + ranks.down > 0,
        lastRunAt: lastRun.get(RANK_AGENT) ?? null,
      },
    };
  } catch (error) {
    console.warn("AI agents: live summary unavailable", error instanceof Error ? error.message : error);
    return {};
  } finally {
    await releaseDb(db);
  }
}

/** Broken links first seen since `since`, newest first, for the bell. */
export async function getNewBrokenLinks(since: Date, take: number): Promise<{ id: string; sourceUrl: string; targetUrl: string; problem: string; firstSeenAt: string }[]> {
  const db = createDb();
  try {
    const rows = await db.brokenLink.findMany({
      where: { state: "open", firstSeenAt: { gte: since } },
      orderBy: { firstSeenAt: "desc" },
      take,
      select: { id: true, sourceUrl: true, targetUrl: true, problem: true, firstSeenAt: true },
    });
    return rows.map((row) => ({ ...row, firstSeenAt: row.firstSeenAt.toISOString() }));
  } finally {
    await releaseDb(db);
  }
}
