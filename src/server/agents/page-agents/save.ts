import "server-only";
import { analyzeKeywords, tokenize } from "@/lib/domain/keyword-density";
import { createDb, releaseDb } from "@/server/db/client";
import { fetchSearchConsoleRows } from "@/server/google/client";
import type { PageFacts } from "@/server/site-health/types";
import { pageKey } from "@/server/site-health/urls";
import { isAgentLive } from "../live";
import { reconcileFindings, type StoredState } from "../findings";
import { isPageIssueType, type PageAgentSlug, type PageIssueType } from "./catalog";
import { brandKey, checkedTypes, densityIssues, focusUse, metaIssues, pickFocusQueries, type PageIssue, type PageSnapshot } from "./rules";

/**
 * The SEO Title & Meta and Keyword Density agents ride on the Broken Link
 * Agent's daily site read: it already loads every page, so these two only
 * look at what it saw. Each run stores the pages' facts in `site_page`,
 * updates the findings, and records a run per agent.
 */

export const PAGE_AGENTS: readonly PageAgentSlug[] = (["meta-tags", "keyword-density"] as const).filter(isAgentLive);
const MAX_ERROR_CHARS = 300;

/** Search Console's figures settle after about three days; the last 28 settled days. */
export function focusWindow(now = new Date()): { from: string; to: string } {
  const day = (offset: number) => new Date(now.getTime() - offset * 86_400_000).toISOString().slice(0, 10);
  return { from: day(30), to: day(3) };
}

/** Rows of (page, query) for the main-search checks, or null when Search Console cannot be read. */
export async function loadPageQueries(): Promise<{ page: string; query: string; clicks: number; impressions: number; position: number }[] | null> {
  // Only the Keyword Density Agent uses them.
  if (!PAGE_AGENTS.includes("keyword-density")) return null;
  try {
    const rows = await fetchSearchConsoleRows(focusWindow(), ["page", "query"]);
    return rows.map((row) => ({ page: row.keys[0]!, query: row.keys[1]!, clicks: row.clicks, impressions: row.impressions, position: row.position }));
  } catch (error) {
    console.warn("Page agents: Search Console unavailable", error instanceof Error ? error.message : error);
    return null;
  }
}

export interface PageAgentRunResult {
  pagesChecked: number;
  /** Issues on the pages read, new or not. */
  found: number;
  newFound: number;
  fixed: number;
  /** Search Console was read, so the main-search checks ran (Keyword Density only). */
  searchConsole: boolean;
}

export function snapshots(pages: readonly PageFacts[], siteUrl: string, queries: Parameters<typeof pickFocusQueries>[0] | null): PageSnapshot[] {
  const focusByPage = queries ? pickFocusQueries(queries, brandKey(siteUrl), pageKey) : new Map();
  return pages.map((page) => {
    const analysis = analyzeKeywords(page.text);
    const focus = focusByPage.get(pageKey(page.url));
    return {
      url: page.url,
      title: page.title,
      metaDescription: page.metaDescription,
      h1Text: page.h1Text,
      h1Count: page.h1Count,
      noindex: page.noindex,
      wordCount: analysis.wordCount,
      terms: analysis.terms,
      focus: focus ? focusUse(focus, { title: page.title, h1Text: page.h1Text, metaDescription: page.metaDescription, tokens: tokenize(page.text) }) : null,
    };
  });
}

async function saveFindings(agent: PageAgentSlug, issues: readonly PageIssue[], readPages: ReadonlySet<string>, judged: ReadonlySet<PageIssueType>, now: Date) {
  const db = createDb();
  try {
    const rows = await db.agentFinding.findMany({ where: { agent }, select: { id: true, url: true, type: true, state: true, detail: true, context: true } });
    const stored = rows.filter((row) => isPageIssueType(row.type)).map((row) => ({ ...row, type: row.type as PageIssueType, state: row.state as StoredState }));
    const changes = reconcileFindings(stored, issues, readPages, judged);

    if (changes.create.length > 0) {
      await db.agentFinding.createMany({
        data: changes.create.map((item) => ({ id: crypto.randomUUID(), agent, ...item, firstSeenAt: now, lastSeenAt: now })),
        skipDuplicates: true,
      });
    }
    const reopen = changes.seen.filter((item) => item.reopen).map((item) => item.id);
    if (reopen.length > 0) {
      await db.agentFinding.updateMany({
        where: { id: { in: reopen }, state: "fixed" },
        data: { state: "open", resolvedAt: null, updatedBy: null, teamworkTaskId: null },
      });
    }
    if (changes.seen.length > 0) {
      await db.agentFinding.updateMany({ where: { id: { in: changes.seen.map((item) => item.id) } }, data: { lastSeenAt: now } });
    }
    // Only rows whose wording changed need their own write.
    const byId = new Map(stored.map((item) => [item.id, item]));
    for (const item of changes.seen) {
      const before = byId.get(item.id);
      if (before && (before.detail !== item.detail || before.context !== item.context)) {
        await db.agentFinding.update({ where: { id: item.id }, data: { detail: item.detail, context: item.context } });
      }
    }
    if (changes.fixed.length > 0) {
      await db.agentFinding.updateMany({
        where: { id: { in: changes.fixed }, state: { in: ["open", "sent"] } },
        data: { state: "fixed", resolvedAt: now, updatedBy: null },
      });
    }
    return { found: issues.length, newFound: changes.create.length + reopen.length, fixed: changes.fixed.length };
  } finally {
    await releaseDb(db);
  }
}

async function recordRun(agent: PageAgentSlug, startedAt: Date, outcome: { result: PageAgentRunResult } | { error: string }) {
  const db = createDb();
  try {
    await db.agentRun.create({
      data: {
        id: crypto.randomUUID(),
        agent,
        startedAt,
        finishedAt: new Date(),
        ...("result" in outcome ? { status: "ok", result: outcome.result as unknown as object } : { status: "error", error: outcome.error.slice(0, MAX_ERROR_CHARS) }),
      },
    });
  } finally {
    await releaseDb(db);
  }
}

/**
 * Stores what the site read saw on `pages` (those read as HTML this run) and
 * runs both page agents on it. Never throws: a failure is recorded on each
 * agent's run, and the Broken Link Agent's own results stand.
 */
export async function runPageAgents(pages: readonly PageFacts[], siteUrl: string, queries: Parameters<typeof pickFocusQueries>[0] | null, startedAt: Date): Promise<void> {
  const now = new Date();
  const fail = (error: unknown) => `The page checks failed: ${error instanceof Error ? error.message : "unknown error"}`;
  let snaps: PageSnapshot[];
  try {
    snaps = snapshots(pages, siteUrl, queries);
    await storePages(snaps, now);
  } catch (error) {
    console.error("Page agents: could not store the pages", error instanceof Error ? error.message : error);
    for (const agent of PAGE_AGENTS) await recordRun(agent, startedAt, { error: fail(error) }).catch(() => undefined);
    return;
  }

  const readPages = new Set(snaps.map((snap) => snap.url));
  const withFocus = queries !== null;
  // Duplicates are judged against every recently read page, not only this run's: a page the run
  // missed can still share a title with one it read.
  const recent = await recentPages(snaps, now).catch(() => snaps);
  const issuesFor: Record<PageAgentSlug, () => PageIssue[]> = {
    "meta-tags": () => metaIssues(recent).filter((issue) => readPages.has(issue.url)),
    "keyword-density": () => densityIssues(snaps, withFocus),
  };
  for (const agent of PAGE_AGENTS) {
    try {
      const counts = await saveFindings(agent, issuesFor[agent](), readPages, checkedTypes(agent, withFocus), now);
      await recordRun(agent, startedAt, { result: { pagesChecked: snaps.length, ...counts, searchConsole: withFocus } });
    } catch (error) {
      console.error(`Page agents: ${agent} failed`, error instanceof Error ? error.message : error);
      await recordRun(agent, startedAt, { error: fail(error) }).catch(() => undefined);
    }
  }
}

/** Pages read in the last week count as the site's current pages. */
const RECENT_MS = 7 * 86_400_000;

async function recentPages(snaps: readonly PageSnapshot[], now: Date): Promise<PageSnapshot[]> {
  const fresh = new Set(snaps.map((snap) => snap.url));
  const db = createDb();
  try {
    const rows = await db.sitePage.findMany({
      where: { readAt: { gte: new Date(now.getTime() - RECENT_MS) }, url: { notIn: [...fresh] } },
      select: { url: true, title: true, metaDescription: true, h1Text: true, h1Count: true, noindex: true, wordCount: true },
    });
    const empty = { 1: [], 2: [], 3: [] };
    return [...snaps, ...rows.map((row) => ({ ...row, terms: empty, focus: null }))];
  } finally {
    await releaseDb(db);
  }
}

/** Replaces the stored facts of the pages read this run; pages not read keep their last facts. */
async function storePages(snaps: readonly PageSnapshot[], now: Date): Promise<void> {
  const db = createDb();
  try {
    await db.$transaction([
      db.sitePage.deleteMany({ where: { url: { in: snaps.map((snap) => snap.url) } } }),
      db.sitePage.createMany({
        data: snaps.map((snap) => ({
          url: snap.url,
          title: snap.title,
          metaDescription: snap.metaDescription,
          h1Text: snap.h1Text,
          h1Count: snap.h1Count,
          noindex: snap.noindex,
          wordCount: snap.wordCount,
          terms: snap.terms as unknown as object,
          focus: snap.focus ? (snap.focus as unknown as object) : undefined,
          readAt: now,
        })),
      }),
    ]);
  } finally {
    await releaseDb(db);
  }
}
