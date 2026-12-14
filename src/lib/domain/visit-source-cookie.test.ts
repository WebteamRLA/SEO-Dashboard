import { describe, expect, it } from "vitest";
import { parseVisitSource, visitSourceFromPayload } from "./visit-source-cookie";

const COOKIE = JSON.stringify({
  v: 1,
  first: { src: "", med: "", cmp: "", ref: "chatgpt.com", click: "", page: "/seo-services/", at: "2026-12-01T10:00:00.000Z" },
  last: { src: "linkedin", med: "paid_social", cmp: "q4-saas", ref: "", click: "linkedin", page: "/contact/", at: "2026-12-10T09:30:00.000Z" },
});

describe("parseVisitSource", () => {
  it("names both visits and keeps their details", () => {
    expect(parseVisitSource(COOKIE)).toEqual({
      first: {
        name: "ChatGPT",
        group: "AI Search",
        landingPage: "/seo-services/",
        referrer: "chatgpt.com",
        utmSource: null,
        utmMedium: null,
        utmCampaign: null,
        at: "2026-12-01T10:00:00.000Z",
      },
      last: {
        name: "LinkedIn Ads",
        group: "Social",
        landingPage: "/contact/",
        referrer: null,
        utmSource: "linkedin",
        utmMedium: "paid_social",
        utmCampaign: "q4-saas",
        at: "2026-12-10T09:30:00.000Z",
      },
    });
  });

  it("reads a direct first visit", () => {
    const direct = { src: "", med: "", cmp: "", ref: "", click: "", page: "/", at: "2026-12-01T10:00:00Z" };
    expect(parseVisitSource({ v: 1, first: direct, last: direct })?.first).toMatchObject({ name: "Direct", group: "Direct", landingPage: "/" });
  });

  it("refuses anything that is not the script's shape", () => {
    expect(parseVisitSource(null)).toBeNull();
    expect(parseVisitSource("not json")).toBeNull();
    expect(parseVisitSource("{}")).toBeNull();
    expect(parseVisitSource(JSON.stringify({ v: 2, first: {}, last: {} }))).toBeNull();
    expect(parseVisitSource(JSON.stringify({ v: 1, first: { src: 5 }, last: {} }))).toBeNull();
    expect(parseVisitSource("x".repeat(9000))).toBeNull();
  });

  it("cuts long values and drops a bad date or a page that is not a path", () => {
    const touch = { src: "a".repeat(1000), page: "javascript:alert(1)", at: "yesterday" };
    const parsed = parseVisitSource({ v: 1, first: touch, last: touch });
    expect(parsed?.first.utmSource).toHaveLength(300);
    expect(parsed?.first.landingPage).toBeNull();
    expect(parsed?.first.at).toBeNull();
  });

  it("keeps only the path of a full landing address", () => {
    const touch = { page: "https://rightleftagency.com/blog/post/?utm_source=x#top" };
    expect(parseVisitSource({ v: 1, first: touch, last: touch })?.first.landingPage).toBe("/blog/post/");
  });
});

describe("visitSourceFromPayload", () => {
  it("reads the key the website adds to a webhook body", () => {
    expect(visitSourceFromPayload({ email: "ada@example.com", rla_visit_source: COOKIE })?.first.name).toBe("ChatGPT");
    expect(visitSourceFromPayload({ email: "ada@example.com" })).toBeNull();
    expect(visitSourceFromPayload([COOKIE])).toBeNull();
  });
});
