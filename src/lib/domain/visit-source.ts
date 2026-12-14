import type { LeadSource, VisitSource } from "@/lib/types";

/**
 * Where a visit came from, by name: "Google Search", "ChatGPT", "LinkedIn",
 * "Clutch", "Direct", or the address of any other website. Pure, so it is
 * unit-tested (visit-source.test.ts).
 *
 * Two inputs share one set of rules, so the dashboard names a source the same
 * way everywhere:
 *
 * - GA4's session source and medium ("chatgpt.com" / "referral", "google" /
 *   "organic"), for the Visitors page;
 * - the website's visit-source cookie, which the website adds to every form
 *   entry it sends (see visit-source-snippet.ts), for Submissions and Leads.
 */

/** The body key the website adds the visitor's cookie under. Never change it: stored entries are read by it. */
export const VISIT_SOURCE_KEY = "rla_visit_source";

type Kind = "ai" | "search" | "social" | "directory" | "email";

interface KnownSite {
  name: string;
  kind: Kind;
  /** Hosts, matched with their subdomains: "facebook.com" also matches "l.facebook.com". */
  hosts: readonly string[];
  /** Plain names a tagged link may use as utm_source: "linkedin", "fb". */
  labels?: readonly string[];
  /** What a paid visit from it is called. */
  paidName?: string;
}

/** Checked in order: Gemini and Gmail before Google, Copilot before Bing. */
const KNOWN_SITES: readonly KnownSite[] = [
  { name: "ChatGPT", kind: "ai", hosts: ["chatgpt.com", "chat.openai.com", "openai.com"], labels: ["chatgpt", "openai"] },
  { name: "Claude", kind: "ai", hosts: ["claude.ai"], labels: ["claude", "anthropic"] },
  { name: "Perplexity", kind: "ai", hosts: ["perplexity.ai"], labels: ["perplexity"] },
  { name: "Gemini", kind: "ai", hosts: ["gemini.google.com", "bard.google.com"], labels: ["gemini", "bard"] },
  { name: "Copilot", kind: "ai", hosts: ["copilot.microsoft.com", "copilot.com", "edgeservices.bing.com"], labels: ["copilot"] },
  { name: "DeepSeek", kind: "ai", hosts: ["deepseek.com"], labels: ["deepseek"] },
  { name: "Grok", kind: "ai", hosts: ["grok.com", "x.ai"], labels: ["grok"] },
  { name: "Meta AI", kind: "ai", hosts: ["meta.ai"] },
  { name: "Other AI tool", kind: "ai", hosts: ["you.com", "phind.com", "poe.com", "mistral.ai"] },
  {
    name: "Email",
    kind: "email",
    hosts: ["mail.google.com", "outlook.live.com", "outlook.office.com", "outlook.office365.com", "mail.yahoo.com", "mail.proton.me", "com.google.android.gm"],
    labels: ["email", "newsletter", "mailchimp"],
  },
  { name: "Google Search", kind: "search", hosts: ["com.google.android.googlequicksearchbox"], labels: ["google"], paidName: "Google Ads" },
  { name: "Bing", kind: "search", hosts: ["bing.com"], labels: ["bing"], paidName: "Microsoft Ads" },
  { name: "DuckDuckGo", kind: "search", hosts: ["duckduckgo.com"], labels: ["duckduckgo"] },
  { name: "Yahoo Search", kind: "search", hosts: ["search.yahoo.com", "yahoo.com"], labels: ["yahoo"] },
  { name: "Brave Search", kind: "search", hosts: ["search.brave.com"] },
  { name: "Ecosia", kind: "search", hosts: ["ecosia.org"], labels: ["ecosia"] },
  { name: "Facebook", kind: "social", hosts: ["facebook.com", "fb.com", "fb.me", "com.facebook.katana"], labels: ["facebook", "fb", "meta"], paidName: "Facebook Ads" },
  { name: "Instagram", kind: "social", hosts: ["instagram.com"], labels: ["instagram", "ig"], paidName: "Instagram Ads" },
  { name: "LinkedIn", kind: "social", hosts: ["linkedin.com", "lnkd.in", "com.linkedin.android"], labels: ["linkedin"], paidName: "LinkedIn Ads" },
  { name: "X (Twitter)", kind: "social", hosts: ["t.co", "twitter.com", "x.com"], labels: ["twitter", "x"], paidName: "X Ads" },
  { name: "YouTube", kind: "social", hosts: ["youtube.com", "youtu.be"], labels: ["youtube"], paidName: "YouTube Ads" },
  { name: "Reddit", kind: "social", hosts: ["reddit.com"], labels: ["reddit"], paidName: "Reddit Ads" },
  { name: "TikTok", kind: "social", hosts: ["tiktok.com"], labels: ["tiktok"], paidName: "TikTok Ads" },
  { name: "Clutch", kind: "directory", hosts: ["clutch.co"], labels: ["clutch"] },
  { name: "G2", kind: "directory", hosts: ["g2.com"], labels: ["g2"] },
  { name: "DesignRush", kind: "directory", hosts: ["designrush.com"], labels: ["designrush"] },
  { name: "GoodFirms", kind: "directory", hosts: ["goodfirms.co"], labels: ["goodfirms"] },
  { name: "UpCity", kind: "directory", hosts: ["upcity.com"], labels: ["upcity"] },
];

/** Google's search hosts: google.com, google.co.uk, google.com.bd… Not docs.google.com or other Google sites. */
const GOOGLE_HOST = /^google\.[a-z]{2,3}(\.[a-z]{2})?$/;

/**
 * Click ids a link can carry, by the platform that adds them, and whether the
 * id means an ad click. Facebook adds fbclid to every outgoing link, ads or
 * not, so it only names the platform.
 */
const CLICK_PLATFORM: Record<string, { site: string; ad: boolean }> = {
  google: { site: "google", ad: true },
  microsoft: { site: "bing", ad: true },
  facebook: { site: "facebook", ad: false },
  linkedin: { site: "linkedin", ad: true },
  tiktok: { site: "tiktok", ad: true },
};

const PAID_MEDIUM = /(^|[^a-z])(cpc|ppc|cpm|cpv|paid|ads?|display|retargeting|sponsored)([^a-z]|$)|^paid|paid$/i;
const EMAIL_MEDIUM = /e-?mail|newsletter/i;
const SOCIAL_MEDIUM = /social/i;
const ORGANIC_MEDIUM = /^organic$/i;

/** What GA4 reports for a visit with no source. */
const GA4_DIRECT = "(direct)";
const GA4_NOT_SET = "(not set)";

const GROUP_OF_KIND: Record<Kind, LeadSource> = {
  ai: "AI Search",
  search: "Organic Search",
  social: "Social",
  directory: "Referral",
  email: "Email",
};

/** "https://www.Clutch.co/profile/x" → "clutch.co"; "ChatGPT.com" → "chatgpt.com"; "linkedin" stays "linkedin". */
export function siteOf(value: string | null | undefined): string {
  if (!value) return "";
  return value
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, "")
    .replace(/[/?#].*$/, "")
    .replace(/:\d+$/, "")
    .replace(/^www\./, "");
}

const onHost = (site: string, host: string) => site === host || site.endsWith(`.${host}`);

function knownSite(site: string): KnownSite | null {
  if (!site) return null;
  const isHost = site.includes(".");
  // A tagged link's plain name: "linkedin", "linkedin_ads", "facebook-paid".
  const label = isHost ? null : site.split(/[^a-z0-9]+/)[0];
  for (const known of KNOWN_SITES) {
    if (isHost && known.hosts.some((host) => onHost(site, host))) return known;
    if (isHost && known.name === "Google Search" && GOOGLE_HOST.test(site)) return known;
    if (label && known.labels?.includes(label)) return known;
  }
  return null;
}

export interface NamedSource {
  name: string;
  group: LeadSource;
}

export const DIRECT: NamedSource = { name: "Direct", group: "Direct" };
const NOT_SET: NamedSource = { name: "Not known", group: "Unknown" };

/**
 * Names one visit's source. `source` is a utm_source or GA4's session source,
 * `referrer` the website that linked, `click` the ad platform whose click id
 * the link carried. A visit with none of them is direct: a typed address, a
 * bookmark, or an app that hides where the link was.
 */
export function nameSource(input: { source?: string | null; medium?: string | null; referrer?: string | null; click?: string | null }): NamedSource {
  const rawSource = input.source?.trim() ?? "";
  const medium = input.medium?.trim().toLowerCase() ?? "";
  if (rawSource.toLowerCase() === GA4_NOT_SET) return NOT_SET;
  const source = rawSource.toLowerCase() === GA4_DIRECT ? "" : siteOf(rawSource);
  const click = input.click ? (CLICK_PLATFORM[input.click.toLowerCase()] ?? null) : null;
  const site = source || siteOf(input.referrer) || click?.site || "";
  const realMedium = medium === "(none)" || medium === "(not set)" ? "" : medium;
  if (!site) return realMedium && EMAIL_MEDIUM.test(realMedium) ? { name: "Email", group: "Email" } : DIRECT;

  const adClick = click?.ad ? click.site : null;
  const paid = Boolean(adClick) || PAID_MEDIUM.test(realMedium);
  // An ad click is named by the platform that ran the ad, whichever site showed it.
  const known = (adClick && !source ? knownSite(adClick) : null) ?? knownSite(site);
  if (known) {
    if (paid && known.paidName) return { name: known.paidName, group: known.kind === "search" ? "Paid Search" : "Social" };
    return { name: known.name, group: GROUP_OF_KIND[known.kind] };
  }
  // Somewhere the list does not know: named by its address, grouped by how the link was tagged.
  if (EMAIL_MEDIUM.test(realMedium)) return { name: "Email", group: "Email" };
  if (paid) return { name: site, group: "Paid Search" };
  if (SOCIAL_MEDIUM.test(realMedium)) return { name: site, group: "Social" };
  if (ORGANIC_MEDIUM.test(realMedium)) return { name: site, group: "Organic Search" };
  return { name: site, group: "Referral" };
}

/** "ChatGPT", or "ChatGPT, then LinkedIn" when the latest visit came from elsewhere. */
export function describeVisitSource(visit: VisitSource): string {
  return visit.first.name === visit.last.name ? visit.first.name : `${visit.first.name}, then ${visit.last.name}`;
}
