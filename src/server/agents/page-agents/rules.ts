import { countPhrase, densityOf, phraseCoverage, tokenize, type KeywordAnalysis } from "@/lib/domain/keyword-density";
import { ISSUES, type FocusKeyword, type PageAgentSlug, type PageIssueType } from "./catalog";

/**
 * The page-level agents' rules. Pure and tested: the daily site read hands in
 * what it saw on each page, and these decide the findings.
 */

export interface PageSnapshot {
  url: string;
  title: string | null;
  metaDescription: string | null;
  h1Text: string | null;
  h1Count: number;
  noindex: boolean;
  wordCount: number;
  terms: KeywordAnalysis["terms"];
  focus: FocusKeyword | null;
}

export interface PageIssue {
  url: string;
  type: PageIssueType;
  detail: string | null;
  context: string | null;
}

export const TITLE_MIN = 30;
export const TITLE_MAX = 60;
export const DESCRIPTION_MIN = 70;
export const DESCRIPTION_MAX = 160;
export const THIN_WORDS = 300;
/** A single word above this share of the text reads as stuffed. */
export const STUFFING_DENSITY = 4.5;
/** A main search with no clicks needs this many impressions in 28 days before its absence is a finding. */
const FINDING_IMPRESSIONS = 50;
/** The share of a search's words a title, heading or text needs to count as using it. */
const COVERED = 2 / 3;
const STUFFING_MIN_COUNT = 8;
const STUFFING_MIN_WORDS = 150;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function path(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}` || "/";
  } catch {
    return url;
  }
}

/** Pages Google is told not to show are nobody's SEO problem. */
const indexable = (pages: readonly PageSnapshot[]) => pages.filter((page) => !page.noindex);

function duplicates(pages: readonly PageSnapshot[], value: (page: PageSnapshot) => string | null): Map<string, string[]> {
  const byValue = new Map<string, string[]>();
  for (const page of pages) {
    const text = value(page)?.trim().toLowerCase();
    if (text) byValue.set(text, [...(byValue.get(text) ?? []), page.url]);
  }
  return byValue;
}

function sharedWith(url: string, urls: readonly string[]): string {
  const others = urls.filter((other) => other !== url);
  const shown = others.slice(0, 2).map(path).join(", ");
  return `Also on ${shown}${others.length > 2 ? ` and ${others.length - 2} more` : ""}`;
}

/** SEO Title & Meta Agent. */
export function metaIssues(pages: readonly PageSnapshot[]): PageIssue[] {
  const live = indexable(pages);
  const titles = duplicates(live, (page) => page.title);
  const descriptions = duplicates(live, (page) => page.metaDescription);
  const issues: PageIssue[] = [];
  const add = (url: string, type: PageIssueType, detail: string | null = null, context: string | null = null) =>
    issues.push({ url, type, detail, context });

  for (const page of live) {
    const title = page.title?.trim() || null;
    if (!title) add(page.url, "missing-title");
    else {
      if (title.length > TITLE_MAX) add(page.url, "title-too-long", `${title.length} characters (aim for ${TITLE_MIN}–${TITLE_MAX})`, title);
      else if (title.length < TITLE_MIN) add(page.url, "title-too-short", `${title.length} characters (aim for ${TITLE_MIN}–${TITLE_MAX})`, title);
      const same = titles.get(title.toLowerCase()) ?? [];
      if (same.length > 1) add(page.url, "duplicate-title", sharedWith(page.url, same), title);
    }

    const description = page.metaDescription?.trim() || null;
    if (!description) add(page.url, "missing-description");
    else {
      if (description.length > DESCRIPTION_MAX) {
        add(page.url, "description-too-long", `${description.length} characters (aim for ${DESCRIPTION_MIN}–${DESCRIPTION_MAX})`, description);
      } else if (description.length < DESCRIPTION_MIN) {
        add(page.url, "description-too-short", `${description.length} characters (aim for ${DESCRIPTION_MIN}–${DESCRIPTION_MAX})`, description);
      }
      const same = descriptions.get(description.toLowerCase()) ?? [];
      if (same.length > 1) add(page.url, "duplicate-description", sharedWith(page.url, same), description);
    }

    if (page.h1Count === 0) add(page.url, "missing-h1");
    else if (page.h1Count > 1) add(page.url, "multiple-h1", plural(page.h1Count, "H1 heading"), page.h1Text);
  }
  return issues;
}

/**
 * Keyword Density Agent. `withFocus` is false when Search Console could not be
 * read this run: then the main-search checks are skipped, not passed.
 */
export function densityIssues(pages: readonly PageSnapshot[], withFocus: boolean): PageIssue[] {
  const issues: PageIssue[] = [];
  for (const page of indexable(pages)) {
    if (page.wordCount < THIN_WORDS) issues.push({ url: page.url, type: "thin-content", detail: `${plural(page.wordCount, "word")} (aim for ${THIN_WORDS}+)`, context: null });

    const top = page.terms[1][0];
    if (page.wordCount >= STUFFING_MIN_WORDS && top && top.count >= STUFFING_MIN_COUNT && top.density > STUFFING_DENSITY) {
      issues.push({
        url: page.url,
        type: "keyword-stuffing",
        detail: `${top.density}% of the words, ${plural(top.count, "time")} (aim for under 3%)`,
        context: top.phrase,
      });
    }

    const focus = page.focus;
    if (!withFocus || !focus || (focus.clicks === 0 && focus.impressions < FINDING_IMPRESSIONS)) continue;
    const searched = `"${focus.query}" (shown ${plural(focus.impressions, "time")}, ${plural(focus.clicks, "click")} in 28 days)`;
    if (!focus.inTitle) issues.push({ url: page.url, type: "focus-not-in-title", detail: `Main search: ${searched}`, context: page.title });
    if (!focus.inH1 && page.h1Count > 0) issues.push({ url: page.url, type: "focus-not-in-h1", detail: `Main search: ${searched}`, context: page.h1Text });
    if (!focus.inText && page.wordCount >= THIN_WORDS) {
      issues.push({ url: page.url, type: "focus-not-in-text", detail: `Main search: ${searched}`, context: focus.query });
    }
  }
  return issues;
}

/** Issue types each agent judged this run; the rest must not be marked fixed. */
export function checkedTypes(agent: PageAgentSlug, withFocus: boolean): Set<PageIssueType> {
  const focusTypes = new Set<PageIssueType>(["focus-not-in-title", "focus-not-in-h1", "focus-not-in-text"]);
  return new Set(
    (Object.keys(ISSUES) as PageIssueType[]).filter((type) => ISSUES[type].agent === agent && (withFocus || !focusTypes.has(type))),
  );
}

// ---------------------------------------------------------------- Main search (focus keyword)

type FocusUse = "inTitle" | "inH1" | "inDescription" | "inText" | "count" | "density";

export interface PageQueryRow {
  page: string;
  query: string;
  clicks: number;
  impressions: number;
  position: number;
}

/** A query must have been shown this often in 28 days to count as the page's main search. */
const MIN_IMPRESSIONS = 10;

/** "rightleftagency" from "https://www.rightleftagency.com/": searches for the brand are not keywords to work on. */
export function brandKey(siteUrl: string): string {
  try {
    const label = new URL(siteUrl).hostname.replace(/^www\./, "").split(".")[0] ?? "";
    return label.toLowerCase().replace(/[^a-z0-9]/g, "");
  } catch {
    return "";
  }
}

export function isBrandQuery(query: string, brand: string): boolean {
  if (brand.length < 4) return false;
  const compact = query.toLowerCase().replace(/[^a-z0-9]/g, "");
  return compact.includes(brand) || (compact.length >= 6 && brand.includes(compact));
}

/**
 * The query that brings the page the most clicks (then impressions), leaving
 * out brand searches. Keys are page URLs as `keyOf` normalises them.
 */
export function pickFocusQueries(
  rows: readonly PageQueryRow[],
  brand: string,
  keyOf: (url: string) => string,
): Map<string, Omit<FocusKeyword, FocusUse>> {
  const best = new Map<string, PageQueryRow>();
  for (const row of rows) {
    if (row.impressions < MIN_IMPRESSIONS || isBrandQuery(row.query, brand) || tokenize(row.query).length === 0) continue;
    const key = keyOf(row.page);
    const current = best.get(key);
    if (!current || row.clicks > current.clicks || (row.clicks === current.clicks && row.impressions > current.impressions)) best.set(key, row);
  }
  return new Map(
    [...best].map(([key, row]) => [
      key,
      { query: row.query, clicks: row.clicks, impressions: row.impressions, position: Math.round(row.position * 10) / 10 },
    ]),
  );
}

/** How the page uses its main search phrase. */
export function focusUse(
  focus: Omit<FocusKeyword, FocusUse>,
  page: { title: string | null; h1Text: string | null; metaDescription: string | null; tokens: readonly string[] },
): FocusKeyword {
  const has = (text: string | readonly string[] | null) => (text ? phraseCoverage(text, focus.query) >= COVERED : false);
  const count = countPhrase(page.tokens, focus.query);
  return {
    ...focus,
    inTitle: has(page.title),
    inH1: has(page.h1Text),
    inDescription: has(page.metaDescription),
    inText: has(page.tokens),
    count,
    density: densityOf(count, tokenize(focus.query).length, page.tokens.length),
  };
}
