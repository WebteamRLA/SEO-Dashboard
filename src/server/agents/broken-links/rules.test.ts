import { describe, expect, it } from "vitest";
import { classifyLink } from "./classify";
import { reconcile, type RunObservations, type StoredFinding } from "./reconcile";
import { addressSimilarity, suggestTarget } from "./suggest";
import { brokenLinkTask } from "./task-text";
import type { LinkVerdict } from "./types";

const SITE = "https://rightleftagency.com";

describe("classifyLink", () => {
  const ok = { failure: null } as const;

  it("calls any 4xx/5xx on our own site broken, except slow-down answers", () => {
    expect(classifyLink("internal", { status: 404, ...ok })).toEqual({ verdict: "broken", status: 404, problem: "Page not found (404)" });
    expect(classifyLink("internal", { status: 500, ...ok })).toMatchObject({ verdict: "broken", problem: "Server error (500)" });
    expect(classifyLink("internal", { status: 403, ...ok })).toMatchObject({ verdict: "broken", problem: "Error 403" });
    expect(classifyLink("internal", { status: 429, ...ok })).toEqual({ verdict: "unchecked" });
    expect(classifyLink("internal", { status: 503, ...ok })).toEqual({ verdict: "unchecked" });
    expect(classifyLink("internal", { status: 0, failure: "timeout" })).toEqual({ verdict: "unchecked" });
    expect(classifyLink("internal", { status: 301, ...ok })).toEqual({ verdict: "ok" });
  });

  it("calls another site's link broken only when the page or the site is gone", () => {
    expect(classifyLink("external", { status: 404, ...ok })).toMatchObject({ verdict: "broken", status: 404 });
    expect(classifyLink("external", { status: 410, ...ok })).toMatchObject({ verdict: "broken", problem: "Page removed (410)" });
    expect(classifyLink("external", { status: 0, failure: "dns" })).toEqual({ verdict: "broken", status: 0, problem: "Website no longer exists" });
    for (const status of [401, 403, 429, 500, 502, 999]) expect(classifyLink("external", { status, ...ok })).toEqual({ verdict: "unchecked" });
    expect(classifyLink("external", { status: 0, failure: "timeout" })).toEqual({ verdict: "unchecked" });
    expect(classifyLink("external", { status: 200, ...ok })).toEqual({ verdict: "ok" });
  });

  it("does not call an internal link broken just because DNS failed (our own site being down is not a broken link)", () => {
    expect(classifyLink("internal", { status: 0, failure: "dns" })).toEqual({ verdict: "unchecked" });
  });
});

describe("suggestTarget", () => {
  const pages = [`${SITE}/`, `${SITE}/services/seo/`, `${SITE}/services/paid-media/`, `${SITE}/resources/b2b-seo-guide/`, `${SITE}/about/`];

  it("matches a page that moved to another section by its own name", () => {
    expect(suggestTarget(`${SITE}/blog/b2b-seo-guide/`, pages)).toBe(`${SITE}/resources/b2b-seo-guide/`);
  });

  it("matches by shared words", () => {
    expect(suggestTarget(`${SITE}/services/paid-media-management/`, pages)).toBe(`${SITE}/services/paid-media/`);
  });

  it("gives no suggestion when nothing is close", () => {
    expect(suggestTarget(`${SITE}/careers/media-buyer/`, pages)).toBeNull();
  });

  it("never suggests the broken address itself", () => {
    expect(suggestTarget(`${SITE}/about/`, pages)).toBeNull();
  });

  it("ignores filler words", () => {
    expect(addressSimilarity(`${SITE}/the-guide/`, `${SITE}/the-team/`)).toBe(0);
  });
});

describe("reconcile", () => {
  const broken: LinkVerdict = { verdict: "broken", status: 404, problem: "Page not found (404)" };
  const page = (path: string) => `${SITE}${path}`;
  const run = (linksByPage: Record<string, string[]>, verdicts: Record<string, LinkVerdict>): RunObservations => ({
    linksByPage: new Map(Object.entries(linksByPage).map(([source, targets]) => [source, new Set(targets)])),
    verdicts: new Map(Object.entries(verdicts)),
    kindOf: (target) => (target.startsWith(SITE) ? "internal" : "external"),
    suggest: (target) => (target === page("/old/") ? page("/new/") : null),
  });
  const stored = (id: string, sourceUrl: string, targetUrl: string, state: StoredFinding["state"]): StoredFinding => ({ id, sourceUrl, targetUrl, state });

  it("creates a finding per page and broken link, with a suggestion for internal links only", () => {
    const result = reconcile(
      [],
      run({ [page("/a/")]: [page("/old/"), "https://gone.test/x"], [page("/b/")]: [page("/old/"), page("/fine/")] }, {
        [page("/old/")]: broken,
        "https://gone.test/x": broken,
        [page("/fine/")]: { verdict: "ok" },
      }),
    );
    expect(result.create).toEqual([
      { sourceUrl: page("/a/"), targetUrl: page("/old/"), kind: "internal", statusCode: 404, problem: "Page not found (404)", suggestion: page("/new/") },
      { sourceUrl: page("/a/"), targetUrl: "https://gone.test/x", kind: "external", statusCode: 404, problem: "Page not found (404)", suggestion: null },
      { sourceUrl: page("/b/"), targetUrl: page("/old/"), kind: "internal", statusCode: 404, problem: "Page not found (404)", suggestion: page("/new/") },
    ]);
    expect(result.fixed).toEqual([]);
  });

  it("keeps a dismissed or sent finding's state while the link is still broken", () => {
    const result = reconcile(
      [stored("d", page("/a/"), page("/old/"), "dismissed"), stored("s", page("/b/"), page("/old/"), "sent")],
      run({ [page("/a/")]: [page("/old/")], [page("/b/")]: [page("/old/")] }, { [page("/old/")]: broken }),
    );
    expect(result.create).toEqual([]);
    expect(result.seen.map((item) => [item.id, item.reopen])).toEqual([["d", false], ["s", false]]);
    expect(result.fixed).toEqual([]);
  });

  it("opens a fixed finding again when the link breaks again", () => {
    const result = reconcile([stored("f", page("/a/"), page("/old/"), "fixed")], run({ [page("/a/")]: [page("/old/")] }, { [page("/old/")]: broken }));
    expect(result.seen).toEqual([{ id: "f", statusCode: 404, problem: "Page not found (404)", suggestion: page("/new/"), reopen: true }]);
  });

  it("marks fixed when the link is off the page or now works", () => {
    const result = reconcile(
      [stored("gone", page("/a/"), page("/old/"), "open"), stored("works", page("/b/"), page("/back/"), "sent")],
      run({ [page("/a/")]: [], [page("/b/")]: [page("/back/")] }, { [page("/back/")]: { verdict: "ok" } }),
    );
    expect(result.fixed).toEqual(["gone", "works"]);
  });

  it("leaves a finding alone when its page was not read or its link could not be checked", () => {
    const result = reconcile(
      [stored("unread", page("/x/"), page("/old/"), "open"), stored("blocked", page("/a/"), "https://slow.test/", "open"), stored("late", page("/a/"), page("/late/"), "open")],
      run({ [page("/a/")]: ["https://slow.test/", page("/late/")] }, { "https://slow.test/": { verdict: "unchecked" } }),
    );
    expect(result).toEqual({ create: [], seen: [], fixed: [] });
  });

  it("does not touch dismissed findings when the link is gone", () => {
    const result = reconcile([stored("d", page("/a/"), page("/old/"), "dismissed")], run({ [page("/a/")]: [] }, {}));
    expect(result.fixed).toEqual([]);
  });
});

describe("brokenLinkTask", () => {
  const base = {
    sourceUrl: `${SITE}/careers/?ref=x`,
    targetUrl: `${SITE}/old/`,
    kind: "internal" as const,
    problem: "Page not found (404)",
    suggestion: `${SITE}/new/`,
    firstSeenAt: new Date("2026-12-18T06:00:00Z"),
  };

  it("names the page and gives the suggested redirect", () => {
    const task = brokenLinkTask(base, "https://seo.example/ai-agents/broken-link");
    expect(task.name).toBe("Fix broken link on /careers/?ref=x");
    expect(task.description).toContain(`Broken link: ${SITE}/old/ (our site)`);
    expect(task.description).toContain(`Redirect the broken address to ${SITE}/new/`);
    expect(task.description).toContain("First seen: 2026-12-18");
    expect(task.description).toContain("Sent from the SEO Dashboard: https://seo.example/ai-agents/broken-link");
  });

  it("asks to replace or remove a link to another site", () => {
    const task = brokenLinkTask({ ...base, kind: "external", targetUrl: "https://gone.test/", suggestion: null }, null);
    expect(task.description).toContain("(another site)");
    expect(task.description).toContain("Replace the link with a working page on that site, or remove it.");
  });
});
