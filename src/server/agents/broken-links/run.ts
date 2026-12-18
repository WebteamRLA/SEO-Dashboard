import "server-only";
import { createDb, releaseDb } from "@/server/db/client";
import { runAgent } from "../runs";
import { siteForChecks } from "@/server/google/connections";
import { fetchPage, linkStatus } from "@/server/site-health/crawl";
import { homePage } from "@/server/site-health/jobs";
import { createGate } from "@/server/site-health/polite-fetch";
import { mapLimit } from "@/server/site-health/pool";
import { fetchSitemapUrls } from "@/server/site-health/sitemap";
import type { PageFacts } from "@/server/site-health/types";
import { isOnSite, pageKey, siteHost } from "@/server/site-health/urls";
import { loadPageQueries, runPageAgents } from "../page-agents/save";
import { createExternalChecker } from "./check";
import { classifyLink } from "./classify";
import { reconcile, type StoredFinding } from "./reconcile";
import { suggestTarget } from "./suggest";
import type { BrokenLinkRunResult, FindingState, LinkCheck, LinkKind, LinkVerdict } from "./types";

/**
 * One run of the Broken Link Agent: read the sitemap pages, check every link
 * on them (this site's and other sites'), and update the findings. Runs daily
 * from cron and when an admin clicks "Run now". Never throws: a failed run is
 * stored with a plain-language reason.
 *
 * A run has about four minutes. Pages come first, up to PAGE_PHASE_MS, then
 * links. Whatever is not reached is simply not judged this run, and the next
 * run starts with the pages this one missed, so a large site is covered over
 * a few days rather than not at all.
 */

export const BROKEN_LINK_AGENT = "broken-link";
export { STALE_RUN_MS } from "../runs";
/**
 * Vercel stops a function at 300 s. Requests are cut off at the deadline, so
 * the rest covers the last ones finishing and saving the findings.
 */
const INVOCATION_BUDGET_MS = 225_000;
const PAGE_PHASE_MS = 150_000;
/** Requests to the site itself at once. The site's firewall rate-limits at six. */
const SITE_CONCURRENCY = 3;
/** Links to other sites checked at once (each site still gets at most two). */
const EXTERNAL_CONCURRENCY = 8;
const MAX_INTERNAL_TARGETS = 1500;
const MAX_EXTERNAL_TARGETS = 1500;
/** Longer links (tracking URLs and the like) are skipped: the database index on a link has a size limit. */
const MAX_URL_CHARS = 2000;

const STATES = new Set<FindingState>(["open", "sent", "dismissed", "fixed"]);
const asState = (value: string): FindingState => (STATES.has(value as FindingState) ? (value as FindingState) : "open");

/** Pages the last good run did not read go first. */
async function pageOrder(urls: readonly string[]): Promise<string[]> {
  const db = createDb();
  try {
    const last = await db.agentRun.findFirst({ where: { agent: BROKEN_LINK_AGENT, status: "ok" }, orderBy: { startedAt: "desc" }, select: { result: true } });
    const read = new Set((last?.result as BrokenLinkRunResult | null)?.readPages ?? []);
    return [...urls.filter((url) => !read.has(url)), ...urls.filter((url) => read.has(url))];
  } finally {
    await releaseDb(db);
  }
}

const isReadable = (page: PageFacts) => page.isHtml && page.status >= 200 && page.status < 300;

async function scan(deadline: number): Promise<BrokenLinkRunResult> {
  const started = Date.now();
  const siteUrl = homePage(await siteForChecks());
  const host = siteHost(siteUrl);
  if (!host) throw new Error("The site address is not a valid URL.");
  const sitemap = await fetchSitemapUrls(siteUrl);
  if (sitemap.length === 0) throw new Error("No pages found in the site's sitemap.");

  // The SEO Title & Meta and Keyword Density agents need each page's main search; fetched alongside the pages.
  const pageQueries = loadPageQueries();

  // ---- Pages
  const pageDeadline = Math.min(deadline, started + PAGE_PHASE_MS);
  const siteGate = createGate();
  const ordered = await pageOrder(sitemap);
  const pages = (
    await mapLimit(ordered, SITE_CONCURRENCY, async (url) => (Date.now() >= pageDeadline ? null : fetchPage(url, siteGate, pageDeadline)))
  ).filter((page): page is PageFacts => page !== null);
  const read = pages.filter(isReadable);

  const linksByPage = new Map<string, Set<string>>();
  const kinds = new Map<string, LinkKind>();
  for (const page of read) {
    if (page.url.length > MAX_URL_CHARS) continue;
    const links = new Set<string>();
    for (const link of page.internalLinks) {
      if (link.length > MAX_URL_CHARS) continue;
      links.add(link);
      kinds.set(link, "internal");
    }
    for (const link of page.externalLinks) {
      if (link.length > MAX_URL_CHARS) continue;
      links.add(link);
      if (!kinds.has(link)) kinds.set(link, isOnSite(link, host) ? "internal" : "external");
    }
    linksByPage.set(page.url, links);
  }

  // ---- Links. A sitemap page read this run already gave its own answer.
  const pageStatus = new Map(pages.filter((page) => page.status !== 429).map((page) => [pageKey(page.url), page.status]));
  const verdicts = new Map<string, LinkVerdict>();
  const internal: string[] = [];
  const external: string[] = [];
  for (const [link, kind] of kinds) {
    if (kind === "external") {
      external.push(link);
      continue;
    }
    const known = pageStatus.get(pageKey(link));
    if (known === undefined) internal.push(link);
    else verdicts.set(link, classifyLink("internal", { status: known, failure: known === 0 ? "network" : null }));
  }

  const checkExternal = createExternalChecker(deadline);
  const internalTargets = internal.slice(0, MAX_INTERNAL_TARGETS);
  const externalTargets = external.slice(0, MAX_EXTERNAL_TARGETS);
  const [internalChecks, externalChecks] = await Promise.all([
    mapLimit(internalTargets, SITE_CONCURRENCY, async (link): Promise<LinkCheck | null> => {
      if (Date.now() >= deadline) return null;
      const status = await linkStatus(link, host, siteGate, deadline);
      return { status, failure: status === 0 ? "network" : null };
    }),
    mapLimit(externalTargets, EXTERNAL_CONCURRENCY, async (link) => (Date.now() >= deadline ? null : checkExternal(link))),
  ]);
  internalTargets.forEach((link, index) => {
    const check = internalChecks[index];
    if (check) verdicts.set(link, classifyLink("internal", check));
  });
  externalTargets.forEach((link, index) => {
    const check = externalChecks[index];
    if (check) verdicts.set(link, classifyLink("external", check));
  });

  // A page can fail for a moment (a deploy, an edit), so every broken link gets a second look before it
  // counts. Out of time for that, it is "not checked" this run, which changes no finding.
  const broken = [...verdicts].filter(([, verdict]) => verdict.verdict === "broken").map(([link]) => link);
  await mapLimit(broken, SITE_CONCURRENCY, async (link) => {
    const kind = kinds.get(link) ?? "external";
    let check: LinkCheck = { status: 0, failure: "network" };
    if (Date.now() < deadline) {
      if (kind === "internal") {
        const status = await linkStatus(link, host, siteGate, deadline);
        check = { status, failure: status === 0 ? "network" : null };
      } else check = await checkExternal(link);
    }
    verdicts.set(link, classifyLink(kind, check));
  });

  // ---- Findings
  const knownBroken = new Set(pages.filter((page) => page.status >= 400 && page.status !== 429).map((page) => page.url));
  const candidates = sitemap.filter((url) => !knownBroken.has(url));
  const db = createDb();
  let changes;
  try {
    const stored: StoredFinding[] = (
      await db.brokenLink.findMany({ select: { id: true, sourceUrl: true, targetUrl: true, state: true } })
    ).map((row) => ({ ...row, state: asState(row.state) }));
    changes = reconcile(stored, {
      linksByPage,
      verdicts,
      kindOf: (target) => kinds.get(target) ?? "external",
      suggest: (target) => suggestTarget(target, candidates),
    });
    const now = new Date();
    if (changes.create.length > 0) {
      await db.brokenLink.createMany({
        data: changes.create.map((finding) => ({ id: crypto.randomUUID(), ...finding, firstSeenAt: now, lastSeenAt: now })),
        skipDuplicates: true,
      });
    }
    // Fixed links that broke again open again, as long as nobody reviewed them meanwhile.
    const reopen = changes.seen.filter((seen) => seen.reopen).map((seen) => seen.id);
    if (reopen.length > 0) {
      await db.brokenLink.updateMany({
        where: { id: { in: reopen }, state: "fixed" },
        data: { state: "open", resolvedAt: null, updatedBy: null, teamworkTaskId: null },
      });
    }
    // Still broken: one write per distinct answer (usually one per broken link), not one per page.
    const groups = new Map<string, { ids: string[]; statusCode: number; problem: string; suggestion: string | null }>();
    for (const seen of changes.seen) {
      const groupKey = JSON.stringify([seen.statusCode, seen.problem, seen.suggestion]);
      const group = groups.get(groupKey) ?? { ids: [], statusCode: seen.statusCode, problem: seen.problem, suggestion: seen.suggestion };
      group.ids.push(seen.id);
      groups.set(groupKey, group);
    }
    for (const { ids, ...data } of groups.values()) {
      await db.brokenLink.updateMany({ where: { id: { in: ids } }, data: { ...data, lastSeenAt: now } });
    }
    // Only findings still open or sent: one dismissed while the run was working stays dismissed.
    if (changes.fixed.length > 0) {
      await db.brokenLink.updateMany({
        where: { id: { in: changes.fixed }, state: { in: ["open", "sent"] } },
        data: { state: "fixed", resolvedAt: now, updatedBy: null },
      });
    }
  } finally {
    await releaseDb(db);
  }

  // The same pages feed the SEO Title & Meta and Keyword Density agents. URLs outside the site are skipped.
  await runPageAgents(
    read.filter((page) => page.url.length <= MAX_URL_CHARS),
    siteUrl,
    await pageQueries,
    new Date(started),
  );

  const all = [...verdicts.values()];
  const reached = internalChecks.filter(Boolean).length + externalChecks.filter(Boolean).length;
  const unreached = internalTargets.length + externalTargets.length - reached + (internal.length - internalTargets.length) + (external.length - externalTargets.length);
  const found = [...linksByPage.values()].reduce((sum, links) => sum + [...links].filter((link) => verdicts.get(link)?.verdict === "broken").length, 0);
  return {
    pagesInSitemap: sitemap.length,
    pagesRead: read.length,
    internalChecked: [...kinds].filter(([link, kind]) => kind === "internal" && verdicts.has(link)).length,
    externalChecked: externalChecks.filter(Boolean).length,
    notChecked: all.filter((verdict) => verdict.verdict === "unchecked").length + unreached,
    found,
    newFound: changes.create.length + changes.seen.filter((seen) => seen.reopen).length,
    fixed: changes.fixed.length,
    complete: pages.length === sitemap.length && unreached === 0,
    readPages: read.map((page) => page.url),
  };
}

export async function runBrokenLinkAgent(): Promise<"ok" | "error" | "skipped"> {
  const deadline = Date.now() + INVOCATION_BUDGET_MS;
  return runAgent(BROKEN_LINK_AGENT, async () => (await scan(deadline)) as unknown as object);
}
