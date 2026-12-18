/**
 * The issues the page-level agents raise, in plain language. Pure data, safe
 * to import from client code (the agent pages show these labels).
 */

export type PageAgentSlug = "meta-tags" | "keyword-density";

export type PageIssueType =
  // SEO Title & Meta Agent
  | "missing-title"
  | "title-too-long"
  | "title-too-short"
  | "duplicate-title"
  | "missing-description"
  | "description-too-long"
  | "description-too-short"
  | "duplicate-description"
  | "missing-h1"
  | "multiple-h1"
  // Keyword Density Agent
  | "focus-not-in-title"
  | "focus-not-in-h1"
  | "focus-not-in-text"
  | "keyword-stuffing"
  | "thin-content";

export type IssuePriority = "high" | "medium" | "low";

export interface IssueInfo {
  agent: PageAgentSlug;
  priority: IssuePriority;
  /** Short name, e.g. "Title too long". */
  title: string;
  /** What to do, one sentence. Also goes into the Teamwork task. */
  fix: string;
  /** What `context` holds, for the table, e.g. "Title". Null when there is none. */
  contextLabel: string | null;
}

export const ISSUES: Record<PageIssueType, IssueInfo> = {
  "missing-title": {
    agent: "meta-tags",
    priority: "high",
    title: "No title",
    fix: "Add a title of 30–60 characters that says what the page offers, with its main keyword near the start.",
    contextLabel: null,
  },
  "title-too-long": {
    agent: "meta-tags",
    priority: "medium",
    title: "Title too long",
    fix: "Shorten the title to 60 characters or fewer, so Google shows it whole.",
    contextLabel: "Title",
  },
  "title-too-short": {
    agent: "meta-tags",
    priority: "low",
    title: "Title too short",
    fix: "Lengthen the title to 30–60 characters: add the main keyword or what makes the page different.",
    contextLabel: "Title",
  },
  "duplicate-title": {
    agent: "meta-tags",
    priority: "medium",
    title: "Same title as other pages",
    fix: "Give each page its own title, so Google can tell them apart.",
    contextLabel: "Title",
  },
  "missing-description": {
    agent: "meta-tags",
    priority: "medium",
    title: "No meta description",
    fix: "Write a meta description of 70–160 characters that tells searchers why to click.",
    contextLabel: null,
  },
  "description-too-long": {
    agent: "meta-tags",
    priority: "low",
    title: "Description too long",
    fix: "Shorten the meta description to 160 characters or fewer, so it is not cut off.",
    contextLabel: "Description",
  },
  "description-too-short": {
    agent: "meta-tags",
    priority: "low",
    title: "Description too short",
    fix: "Lengthen the meta description to 70–160 characters, with a reason to click.",
    contextLabel: "Description",
  },
  "duplicate-description": {
    agent: "meta-tags",
    priority: "low",
    title: "Same description as other pages",
    fix: "Give each page its own meta description.",
    contextLabel: "Description",
  },
  "missing-h1": {
    agent: "meta-tags",
    priority: "medium",
    title: "No main heading (H1)",
    fix: "Add one H1 heading that says what the page is about.",
    contextLabel: null,
  },
  "multiple-h1": {
    agent: "meta-tags",
    priority: "low",
    title: "More than one H1",
    fix: "Keep one H1 heading and make the others sub-headings (H2).",
    contextLabel: "First H1",
  },
  "focus-not-in-title": {
    agent: "keyword-density",
    priority: "medium",
    title: "Main search not in title",
    fix: "If this is a search the page should win, work it into the title, ideally near the start. If not, dismiss the finding.",
    contextLabel: "Title",
  },
  "focus-not-in-h1": {
    agent: "keyword-density",
    priority: "low",
    title: "Main search not in H1",
    fix: "Use the page's main search phrase, or a close variant, in its H1 heading.",
    contextLabel: "H1",
  },
  "focus-not-in-text": {
    agent: "keyword-density",
    priority: "medium",
    title: "Main search not in the text",
    fix: "Use the page's main search phrase naturally in the text, a few times.",
    contextLabel: "Main search",
  },
  "keyword-stuffing": {
    agent: "keyword-density",
    priority: "medium",
    title: "One word used too often",
    fix: "Use this word less, with synonyms instead: very high density reads badly and can look like keyword stuffing to Google.",
    contextLabel: "Word",
  },
  "thin-content": {
    agent: "keyword-density",
    priority: "medium",
    title: "Very little text",
    fix: "Add useful text (300 words or more) so the page can rank for what it offers.",
    contextLabel: null,
  },
};

export const PRIORITY_RANK: Record<IssuePriority, number> = { high: 0, medium: 1, low: 2 };

export function issuesOf(agent: PageAgentSlug): PageIssueType[] {
  return (Object.keys(ISSUES) as PageIssueType[]).filter((type) => ISSUES[type].agent === agent);
}

export function isPageIssueType(value: string): value is PageIssueType {
  return Object.hasOwn(ISSUES, value);
}

/**
 * The page's main Search Console query, and how the page uses it. The `in…`
 * flags mean most of its words are there, in any order.
 */
export interface FocusKeyword {
  query: string;
  clicks: number;
  impressions: number;
  /** Average position, one decimal. */
  position: number;
  inTitle: boolean;
  inH1: boolean;
  inDescription: boolean;
  inText: boolean;
  /** Times the exact phrase appears in the page's text. */
  count: number;
  /** Percent of the text's words, one decimal. */
  density: number;
}
