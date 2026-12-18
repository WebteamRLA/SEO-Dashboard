import "server-only";
import { nextDailyRun } from "@/lib/domain/agent-schedule";
import { requireSessionUser } from "@/server/auth/session";
import { BROKEN_LINK_AGENT } from "@/server/agents/broken-links/run";
import { isPageIssueType, type FocusKeyword, type PageAgentSlug, type PageIssueType } from "@/server/agents/page-agents/catalog";
import type { PageAgentRunResult } from "@/server/agents/page-agents/save";
import { STALE_RUN_MS } from "@/server/agents/runs";
import { createDb, releaseDb } from "@/server/db/client";
import { teamworkCardUrl, teamworkSite } from "@/server/teamwork/lead-cards";
import { BROKEN_LINK_RUN_HOUR_UTC, type FindingState } from "./agents";

/** The SEO Title & Meta and Keyword Density agents' pages. */

const CLOSED_WINDOW_MS = 90 * 86_400_000;
const MAX_CLOSED = 500;
/** Pages not read for this long are off the site, or out of its sitemap. */
const CURRENT_PAGE_MS = 7 * 86_400_000;
const STATES = new Set<string>(["open", "sent", "dismissed", "fixed"]);

export interface PageFinding {
  id: string;
  url: string;
  type: PageIssueType;
  detail: string | null;
  context: string | null;
  state: FindingState;
  firstSeenAt: string;
  resolvedAt: string | null;
  updatedBy: string | null;
  teamworkUrl: string | null;
}

/** One page in the Keyword Density Agent's list. Its full word lists load on demand. */
export interface PageRow {
  url: string;
  title: string | null;
  wordCount: number;
  /** Its most used two-word phrase, else its most used word. */
  topTerm: { phrase: string; count: number; density: number } | null;
  focus: FocusKeyword | null;
}

export interface PageAgentData {
  agent: PageAgentSlug;
  lastRun: { finishedAt: string; result: PageAgentRunResult } | null;
  error: { message: string; at: string } | null;
  running: boolean;
  nextRunAt: string;
  findings: PageFinding[];
  fixedRecently: number;
  /** Keyword Density only; empty for the other agent. */
  pages: PageRow[];
  canReview: boolean;
  canRun: boolean;
}

export async function getPageAgent(agent: PageAgentSlug): Promise<PageAgentData> {
  const user = await requireSessionUser();
  return loadPageAgent(agent, user.role);
}

/** The agent page's data for someone with `role`. Callers check the session first. */
export async function loadPageAgent(agent: PageAgentSlug, role: string): Promise<PageAgentData> {
  const now = Date.now();
  const db = createDb();
  try {
    const [runs, siteRead, active, closed, pages, site] = await Promise.all([
      db.agentRun.findMany({ where: { agent }, orderBy: { startedAt: "desc" }, take: 10 }),
      // The daily site read belongs to the Broken Link Agent; this agent works on what it reads.
      db.agentRun.findFirst({
        where: { agent: BROKEN_LINK_AGENT },
        orderBy: { startedAt: "desc" },
        select: { status: true, error: true, startedAt: true, finishedAt: true },
      }),
      db.agentFinding.findMany({ where: { agent, state: { in: ["open", "sent"] } }, orderBy: [{ firstSeenAt: "desc" }, { url: "asc" }] }),
      db.agentFinding.findMany({
        where: { agent, state: { in: ["fixed", "dismissed"] }, resolvedAt: { gte: new Date(now - CLOSED_WINDOW_MS) } },
        orderBy: { resolvedAt: "desc" },
        take: MAX_CLOSED,
      }),
      agent === "keyword-density"
        ? db.sitePage.findMany({
            where: { readAt: { gte: new Date(now - CURRENT_PAGE_MS) }, noindex: false },
            select: { url: true, title: true, wordCount: true, terms: true, focus: true },
            orderBy: { url: "asc" },
          })
        : [],
      teamworkSite(),
    ]);

    const ok = runs.find((run) => run.status === "ok");
    const failures = [runs[0], siteRead].flatMap((run) =>
      run?.status === "error" && (!ok || run.startedAt > ok.startedAt) ? [{ message: run.error ?? "The run failed.", at: (run.finishedAt ?? run.startedAt).toISOString() }] : [],
    );
    const monthAgo = now - 30 * 86_400_000;

    return {
      agent,
      lastRun: ok ? { finishedAt: (ok.finishedAt ?? ok.startedAt).toISOString(), result: ok.result as unknown as PageAgentRunResult } : null,
      error: failures[0] ?? null,
      running: siteRead?.status === "running" && now - siteRead.startedAt.getTime() < STALE_RUN_MS,
      nextRunAt: nextDailyRun(new Date(now), BROKEN_LINK_RUN_HOUR_UTC).toISOString(),
      findings: [...active, ...closed].flatMap((row) =>
        isPageIssueType(row.type)
          ? [
              {
                id: row.id,
                url: row.url,
                type: row.type,
                detail: row.detail,
                context: row.context,
                state: (STATES.has(row.state) ? row.state : "open") as FindingState,
                firstSeenAt: row.firstSeenAt.toISOString(),
                resolvedAt: row.resolvedAt?.toISOString() ?? null,
                updatedBy: row.updatedBy,
                teamworkUrl: row.teamworkTaskId ? teamworkCardUrl(site, row.teamworkTaskId) : null,
              },
            ]
          : [],
      ),
      fixedRecently: closed.filter((row) => row.state === "fixed" && row.resolvedAt && row.resolvedAt.getTime() >= monthAgo).length,
      pages: pages.map((page) => {
        const terms = page.terms as unknown as Record<"1" | "2", PageRow["topTerm"][]>;
        return {
          url: page.url,
          title: page.title,
          wordCount: page.wordCount,
          topTerm: terms["2"]?.[0] ?? terms["1"]?.[0] ?? null,
          focus: page.focus as unknown as FocusKeyword | null,
        };
      }),
      canReview: role === "admin" || role === "manager",
      canRun: role === "admin",
    };
  } finally {
    await releaseDb(db);
  }
}
