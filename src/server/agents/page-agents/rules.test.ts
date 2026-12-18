import { describe, expect, it } from "vitest";
import { tokenize } from "@/lib/domain/keyword-density";
import { reconcileFindings } from "../findings";
import { brandKey, checkedTypes, densityIssues, focusUse, isBrandQuery, metaIssues, pickFocusQueries, type PageSnapshot } from "./rules";

const SITE = "https://rightleftagency.com";

function page(path: string, over: Partial<PageSnapshot> = {}): PageSnapshot {
  return {
    url: `${SITE}${path}`,
    title: `A good title for the page at ${path} here`,
    metaDescription: `A meta description long enough to pass the seventy character minimum for ${path}.`,
    h1Text: "Heading",
    h1Count: 1,
    noindex: false,
    wordCount: 800,
    terms: { 1: [], 2: [], 3: [] },
    focus: null,
    ...over,
  };
}

const types = (issues: { type: string }[]) => issues.map((issue) => issue.type).sort();

describe("metaIssues", () => {
  it("finds nothing on a well-formed page", () => {
    expect(metaIssues([page("/a/")])).toEqual([]);
  });

  it("flags missing, long and short titles and descriptions, and H1 problems", () => {
    expect(types(metaIssues([page("/a/", { title: null, metaDescription: null, h1Count: 0 })]))).toEqual([
      "missing-description",
      "missing-h1",
      "missing-title",
    ]);
    const long = metaIssues([page("/b/", { title: "x".repeat(61), metaDescription: "y".repeat(161), h1Count: 3 })]);
    expect(types(long)).toEqual(["description-too-long", "multiple-h1", "title-too-long"]);
    expect(long.find((issue) => issue.type === "title-too-long")).toMatchObject({ detail: "61 characters (aim for 30–60)", context: "x".repeat(61) });
    expect(types(metaIssues([page("/c/", { title: "Short", metaDescription: "Too short." })]))).toEqual(["description-too-short", "title-too-short"]);
  });

  it("flags duplicates on each page, naming the others, ignoring case", () => {
    const issues = metaIssues([page("/a/", { title: "Same Title For Both Of These Pages Here" }), page("/b/", { title: "same title for both of these pages here" })]);
    expect(issues.filter((issue) => issue.type === "duplicate-title").map((issue) => [issue.url, issue.detail])).toEqual([
      [`${SITE}/a/`, "Also on /b/"],
      [`${SITE}/b/`, "Also on /a/"],
    ]);
  });

  it("skips pages hidden from Google", () => {
    expect(metaIssues([page("/hidden/", { title: null, noindex: true })])).toEqual([]);
  });
});

describe("densityIssues", () => {
  const focus = { query: "b2b seo agency", clicks: 12, impressions: 300, position: 8.2, inTitle: true, inH1: true, inDescription: true, inText: true, count: 3, density: 1.1 };

  it("flags thin pages and one word used too often", () => {
    const stuffed = page("/a/", { wordCount: 400, terms: { 1: [{ phrase: "seo", count: 30, density: 7.5 }], 2: [], 3: [] } });
    const issues = densityIssues([stuffed, page("/thin/", { wordCount: 120 })], true);
    expect(issues).toEqual([
      { url: `${SITE}/a/`, type: "keyword-stuffing", detail: "7.5% of the words, 30 times (aim for under 3%)", context: "seo" },
      { url: `${SITE}/thin/`, type: "thin-content", detail: "120 words (aim for 300+)", context: null },
    ]);
  });

  it("flags a main search missing from the title, H1 and text", () => {
    const issues = densityIssues([page("/a/", { focus: { ...focus, inTitle: false, inH1: false, inText: false } })], true);
    expect(types(issues)).toEqual(["focus-not-in-h1", "focus-not-in-text", "focus-not-in-title"]);
    expect(issues[0]?.detail).toBe('Main search: "b2b seo agency" (shown 300 times, 12 clicks in 28 days)');
  });

  it("ignores a main search with no clicks that was rarely shown", () => {
    expect(densityIssues([page("/a/", { focus: { ...focus, clicks: 0, impressions: 49, inTitle: false } })], true)).toEqual([]);
  });

  it("skips main-search checks when Search Console was not read", () => {
    expect(densityIssues([page("/a/", { focus: { ...focus, inTitle: false } })], false)).toEqual([]);
    expect(checkedTypes("keyword-density", false).has("focus-not-in-title")).toBe(false);
    expect(checkedTypes("keyword-density", true).has("focus-not-in-title")).toBe(true);
  });
});

describe("main search", () => {
  const brand = brandKey(`${SITE}/`);

  it("recognises brand searches", () => {
    expect(brand).toBe("rightleftagency");
    expect(isBrandQuery("Right Left Agency reviews", brand)).toBe(true);
    expect(isBrandQuery("rightleft agency", brand)).toBe(true);
    expect(isBrandQuery("b2b seo agency", brand)).toBe(false);
  });

  it("picks the query with most clicks per page, then impressions, skipping brand and rare ones", () => {
    const picked = pickFocusQueries(
      [
        { page: `${SITE}/a/`, query: "right left agency", clicks: 50, impressions: 500, position: 1 },
        { page: `${SITE}/a/`, query: "b2b seo", clicks: 4, impressions: 100, position: 7.26 },
        { page: `${SITE}/a/`, query: "seo for b2b", clicks: 4, impressions: 200, position: 9 },
        { page: `${SITE}/a/`, query: "rare", clicks: 9, impressions: 3, position: 2 },
      ],
      brand,
      (url) => url,
    );
    expect(picked.get(`${SITE}/a/`)).toEqual({ query: "seo for b2b", clicks: 4, impressions: 200, position: 9 });
  });

  it("reports where the page uses its main search", () => {
    const use = focusUse(
      { query: "B2B SEO", clicks: 1, impressions: 20, position: 4 },
      { title: "B2B SEO Agency", h1Text: "Grow faster", metaDescription: null, tokens: tokenize("We do b2b seo. B2B SEO works. More words here now") },
    );
    expect(use).toMatchObject({ inTitle: true, inH1: false, inDescription: false, inText: true, count: 2, density: 36.4 });
  });
});

describe("reconcileFindings", () => {
  const found = (url: string, type: string) => ({ url, type, detail: null, context: null });
  const stored = (id: string, url: string, type: string, state: "open" | "sent" | "dismissed" | "fixed") => ({ id, url, type, state });

  it("creates new, keeps review states, reopens fixed ones", () => {
    const changes = reconcileFindings(
      [stored("d", "/a", "t", "dismissed"), stored("f", "/b", "t", "fixed")],
      [found("/a", "t"), found("/b", "t"), found("/c", "t")],
      new Set(["/a", "/b", "/c"]),
      new Set(["t"]),
    );
    expect(changes.create.map((item) => item.url)).toEqual(["/c"]);
    expect(changes.seen.map((item) => [item.id, item.reopen])).toEqual([["d", false], ["f", true]]);
    expect(changes.fixed).toEqual([]);
  });

  it("fixes only issues whose page was read and whose type was judged", () => {
    const changes = reconcileFindings(
      [stored("gone", "/a", "t", "open"), stored("unread", "/x", "t", "open"), stored("unjudged", "/a", "u", "sent"), stored("dis", "/a", "v", "dismissed")],
      [],
      new Set(["/a"]),
      new Set(["t", "v"]),
    );
    expect(changes.fixed).toEqual(["gone"]);
  });
});
