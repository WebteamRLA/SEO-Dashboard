import { describe, expect, it } from "vitest";
import { describeVisitSource, nameSource, siteOf } from "./visit-source";
import type { VisitSource, VisitTouch } from "@/lib/types";

describe("siteOf", () => {
  it("reduces an address to its host, without www", () => {
    expect(siteOf("https://www.Clutch.co/profile/right-left-agency?x=1")).toBe("clutch.co");
    expect(siteOf("ChatGPT.com")).toBe("chatgpt.com");
    expect(siteOf("android-app://com.linkedin.android/")).toBe("com.linkedin.android");
    expect(siteOf("linkedin")).toBe("linkedin");
    expect(siteOf(null)).toBe("");
  });
});

describe("nameSource", () => {
  const cases: [Parameters<typeof nameSource>[0], string, string][] = [
    // GA4 session source and medium
    [{ source: "google", medium: "organic" }, "Google Search", "Organic Search"],
    [{ source: "google", medium: "cpc" }, "Google Ads", "Paid Search"],
    [{ source: "bing", medium: "organic" }, "Bing", "Organic Search"],
    [{ source: "chatgpt.com", medium: "referral" }, "ChatGPT", "AI Search"],
    [{ source: "chatgpt.com", medium: "(not set)" }, "ChatGPT", "AI Search"],
    [{ source: "claude.ai", medium: "referral" }, "Claude", "AI Search"],
    [{ source: "perplexity.ai", medium: "referral" }, "Perplexity", "AI Search"],
    [{ source: "gemini.google.com", medium: "referral" }, "Gemini", "AI Search"],
    [{ source: "copilot.microsoft.com", medium: "referral" }, "Copilot", "AI Search"],
    [{ source: "edgeservices.bing.com", medium: "referral" }, "Copilot", "AI Search"],
    [{ source: "l.facebook.com", medium: "referral" }, "Facebook", "Social"],
    [{ source: "m.facebook.com", medium: "referral" }, "Facebook", "Social"],
    [{ source: "linkedin.com", medium: "referral" }, "LinkedIn", "Social"],
    [{ source: "lnkd.in", medium: "referral" }, "LinkedIn", "Social"],
    [{ source: "t.co", medium: "referral" }, "X (Twitter)", "Social"],
    [{ source: "clutch.co", medium: "referral" }, "Clutch", "Referral"],
    [{ source: "mail.google.com", medium: "referral" }, "Email", "Email"],
    [{ source: "(direct)", medium: "(none)" }, "Direct", "Direct"],
    [{ source: "(not set)", medium: "(not set)" }, "Not known", "Unknown"],
    [{ source: "example.com", medium: "referral" }, "example.com", "Referral"],
    [{ source: "duckduckgo", medium: "organic" }, "DuckDuckGo", "Organic Search"],
    // Tagged links
    [{ source: "linkedin", medium: "paid_social" }, "LinkedIn Ads", "Social"],
    [{ source: "linkedin_post", medium: "social" }, "LinkedIn", "Social"],
    [{ source: "facebook", medium: "cpc" }, "Facebook Ads", "Social"],
    [{ source: "newsletter", medium: "email" }, "Email", "Email"],
    [{ source: "hubspot", medium: "email" }, "Email", "Email"],
    [{ source: "partner-site", medium: "cpc" }, "partner-site", "Paid Search"],
    [{ source: "chatgpt.com" }, "ChatGPT", "AI Search"],
    // The website's cookie: a referrer, or an ad click id with no tags
    [{ referrer: "www.google.co.uk" }, "Google Search", "Organic Search"],
    [{ referrer: "com.google.android.googlequicksearchbox" }, "Google Search", "Organic Search"],
    [{ referrer: "chatgpt.com" }, "ChatGPT", "AI Search"],
    [{ referrer: "www.perplexity.ai" }, "Perplexity", "AI Search"],
    [{ referrer: "clutch.co" }, "Clutch", "Referral"],
    [{ click: "google" }, "Google Ads", "Paid Search"],
    [{ click: "microsoft" }, "Microsoft Ads", "Paid Search"],
    [{ referrer: "www.facebook.com", click: "facebook" }, "Facebook", "Social"],
    [{ referrer: "l.instagram.com", click: "facebook" }, "Instagram", "Social"],
    [{ click: "facebook" }, "Facebook", "Social"],
    [{ source: "facebook", medium: "cpc", click: "facebook" }, "Facebook Ads", "Social"],
    [{ referrer: "googleadservices.com", click: "google" }, "Google Ads", "Paid Search"],
    [{ referrer: "youtube.com", click: "google" }, "Google Ads", "Paid Search"],
    [{ referrer: "docs.google.com" }, "docs.google.com", "Referral"],
    [{ source: "search.google.com", medium: "referral" }, "search.google.com", "Referral"],
    [{ referrer: "google.com" }, "Google Search", "Organic Search"],
    [{}, "Direct", "Direct"],
  ];

  it.each(cases)("%j is %s (%s)", (input, name, group) => {
    expect(nameSource(input)).toEqual({ name, group });
  });

  it("does not mistake look-alike hosts", () => {
    expect(nameSource({ referrer: "notclutch.co" }).name).toBe("notclutch.co");
    expect(nameSource({ referrer: "googleblog.example.com" }).name).toBe("googleblog.example.com");
  });
});

describe("describeVisitSource", () => {
  const touch = (name: string): VisitTouch => ({
    name,
    group: "Referral",
    landingPage: null,
    referrer: null,
    utmSource: null,
    utmMedium: null,
    utmCampaign: null,
    at: null,
  });
  it("names the latest visit only when it differs", () => {
    expect(describeVisitSource({ first: touch("ChatGPT"), last: touch("ChatGPT") } satisfies VisitSource)).toBe("ChatGPT");
    expect(describeVisitSource({ first: touch("ChatGPT"), last: touch("LinkedIn") })).toBe("ChatGPT, then LinkedIn");
  });
});
