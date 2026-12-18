import "server-only";
import { createSwrCache } from "@/server/cache/swr";
import { analyticsAccess, searchConsoleAccess } from "./connections";
import {
  ga4BreakdownRequest,
  parseGa4Breakdown,
  parseKeywords,
  parsePages,
  parseSearchDays,
  PREVIOUS_QUERY_ROWS,
  searchConsoleBreakdown,
  TOP_ROWS,
  type KeywordRow,
  type PageRow,
  type SearchDay,
  type TrafficBreakdown,
} from "./analytics";
import {
  behaviorRequests,
  parseBehavior,
  parseSocial,
  socialRequest,
  type BehaviorData,
  type SocialTraffic,
} from "./engagement";
import {
  ga4BatchRequest,
  parseGa4Batch,
  parseSearchConsole,
  searchConsolePath,
  searchConsoleQuery,
  type Comparison,
  type ReportWindow,
  type SearchTotals,
  type TrafficTotals,
} from "./reports";
import { parseTrafficOverview, trafficOverviewRequests, type TrafficOverview } from "./traffic-overview";
import { eventListRequest, eventsRequest, parseEvents, type EventsData } from "./events";
import type { TrafficSegment } from "@/lib/traffic-segment";
import { aiVisitsRequest, parseAiVisits, type AiVisits } from "./ai-visits";

export class GoogleRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GoogleRequestError";
  }
}

/** Short, so an outage costs a page load seconds, not half a minute. */
const TIMEOUT_MS = 8_000;
/** Google reports change slowly; this keeps page loads off the API quota. */
const REPORT_TTL_MS = 10 * 60_000;
/** Older reports are still shown at once while they refresh in the background. */
const STALE_MS = 6 * 60 * 60_000;
/** A failure is remembered briefly, so a broken credential is not retried on every load. */
const FAILURE_TTL_MS = 60_000;

/** A working access token; `fresh` skips a cached one. */
type TokenSource = (fresh?: boolean) => Promise<string>;

/** Who the request is made as, for the error messages. */
interface Caller {
  token: TokenSource;
  via: "service-account" | "google-account";
}

/** Plain-language hints for the failures people actually hit while granting access. */
function describeFailure(service: string, caller: Caller, status: number, message: string | undefined): string {
  const who = caller.via === "google-account" ? "the connected Google account" : "the service account";
  if (status === 403 && /has not been used|is disabled/i.test(message ?? "")) {
    return `${service}: the API is not enabled in the Google Cloud project.`;
  }
  if (status === 403 || status === 404) {
    return `${service}: ${who} has no access to this property (${status}).`;
  }
  return `${service} returned ${status}${message ? `: ${message}` : ""}.`;
}

async function send(service: string, caller: Caller, url: string, body: unknown, fresh = false): Promise<Response> {
  const bearer = await caller.token(fresh);
  try {
    return await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${bearer}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") {
      throw new GoogleRequestError(`${service} did not respond in time.`);
    }
    throw new GoogleRequestError(`Could not reach ${service}.`);
  }
}

/** Google is now and then slow for a moment: a request that times out is tried once more. */
async function sendWithRetry(service: string, caller: Caller, url: string, body: unknown): Promise<Response> {
  try {
    return await send(service, caller, url, body);
  } catch (error) {
    if (error instanceof GoogleRequestError && /did not respond in time/.test(error.message)) return send(service, caller, url, body);
    throw error;
  }
}

async function post<T>(service: string, url: string, body: unknown, caller: Caller): Promise<T> {
  let response = await sendWithRetry(service, caller, url, body);
  if (response.status === 401) {
    // The cached token was revoked early (e.g. the key was rotated): get a new one, once.
    response = await send(service, caller, url, body, true);
  }
  const json = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
  if (!response.ok) {
    // Google's error message names the API or permission problem; it never holds the token.
    throw new GoogleRequestError(describeFailure(service, caller, response.status, json?.error?.message));
  }
  return json as T;
}

/**
 * Google reports change slowly. A report under REPORT_TTL_MS old is served as
 * is; one up to STALE_MS old is served at once while a background request
 * refreshes it; identical requests in flight share one call. A failure is
 * remembered for FAILURE_TTL_MS.
 */
const reports = createSwrCache<unknown>({ freshMs: REPORT_TTL_MS, staleMs: STALE_MS, failureMs: FAILURE_TTL_MS });

function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  return reports(key, load) as Promise<T>;
}

export async function fetchSearchTotals(window: ReportWindow): Promise<Comparison<SearchTotals>> {
  const access = await searchConsoleAccess();
  const url = `https://www.googleapis.com${searchConsolePath(access.site)}`;
  return cached(`gsc|${access.site}|${window.current.from}|${window.current.to}`, async () => {
    const [current, previous] = await Promise.all([
      post("Search Console", url, searchConsoleQuery(window.current), access),
      post("Search Console", url, searchConsoleQuery(window.previous), access),
    ]);
    return { current: parseSearchConsole(current), previous: parseSearchConsole(previous) };
  });
}

export async function fetchTrafficTotals(window: ReportWindow): Promise<Comparison<TrafficTotals>> {
  const ga4 = await analyticsAccess();
  const property = ga4.property;
  const url = `https://analyticsdata.googleapis.com/v1beta/properties/${property}:batchRunReports`;
  return cached(`ga4|${property}|${window.current.from}|${window.current.to}`, async () =>
    parseGa4Batch(await post("Google Analytics", url, ga4BatchRequest(window), ga4)),
  );
}

export interface SearchBreakdown {
  daily: SearchDay[];
  keywords: KeywordRow[];
  pages: PageRow[];
}

/**
 * Daily rows, top queries (with position change against the previous period)
 * and top pages for the window. Four Search Console calls, made in parallel.
 */
export async function fetchSearchBreakdown(window: ReportWindow): Promise<SearchBreakdown> {
  const access = await searchConsoleAccess();
  const url = `https://www.googleapis.com${searchConsolePath(access.site)}`;
  return cached(`gsc-breakdown|${access.site}|${window.current.from}|${window.current.to}`, async () => {
    const [daily, queries, previousQueries, pages] = await Promise.all([
      post("Search Console", url, searchConsoleBreakdown(window.current, "date", 1000), access),
      post("Search Console", url, searchConsoleBreakdown(window.current, "query", TOP_ROWS), access),
      post("Search Console", url, searchConsoleBreakdown(window.previous, "query", PREVIOUS_QUERY_ROWS), access),
      post("Search Console", url, searchConsoleBreakdown(window.current, "page", TOP_ROWS), access),
    ]);
    return {
      daily: parseSearchDays(daily),
      keywords: parseKeywords(queries, previousQueries),
      pages: parsePages(pages),
    };
  });
}

/** Channels, daily sessions and organic landing pages for the window, in one GA4 batch call. */
export async function fetchTrafficBreakdown(window: ReportWindow): Promise<TrafficBreakdown> {
  const ga4 = await analyticsAccess();
  const property = ga4.property;
  const url = `https://analyticsdata.googleapis.com/v1beta/properties/${property}:batchRunReports`;
  return cached(`ga4-breakdown|${property}|${window.current.from}|${window.current.to}`, async () =>
    parseGa4Breakdown(await post("Google Analytics", url, ga4BreakdownRequest(window), ga4)),
  );
}

function ga4BatchUrl(property: string): string {
  return `https://analyticsdata.googleapis.com/v1beta/properties/${property}:batchRunReports`;
}

/** Engagement, pages, enquiry landing pages, key events and devices: two GA4 batch calls in parallel. */
export async function fetchBehavior(window: ReportWindow): Promise<BehaviorData> {
  const ga4 = await analyticsAccess();
  const property = ga4.property;
  const url = ga4BatchUrl(property);
  return cached(`ga4-behavior|${property}|${window.current.from}|${window.current.to}`, async () => {
    const [a, b] = behaviorRequests(window);
    const [batchA, batchB] = await Promise.all([post("Google Analytics", url, a, ga4), post("Google Analytics", url, b, ga4)]);
    return parseBehavior(batchA, batchB);
  });
}

/** Visits, channels, daily visits and landing pages for the Traffic page: two GA4 batch calls in parallel. */
export async function fetchTrafficOverview(window: ReportWindow): Promise<TrafficOverview> {
  const ga4 = await analyticsAccess();
  const property = ga4.property;
  const url = ga4BatchUrl(property);
  return cached(`ga4-traffic-overview|${property}|${window.current.from}|${window.current.to}`, async () => {
    const [a, b] = trafficOverviewRequests(window);
    const [batchA, batchB] = await Promise.all([post("Google Analytics", url, a, ga4), post("Google Analytics", url, b, ga4)]);
    return parseTrafficOverview(batchA, batchB);
  });
}

/** Every event the site sent, key events by day and the pages that led to them, in one GA4 batch call, for one traffic segment. */
export async function fetchEvents(window: ReportWindow, segment: TrafficSegment = "all"): Promise<EventsData> {
  const ga4 = await analyticsAccess();
  const property = ga4.property;
  return cached(`ga4-events|${property}|${window.current.from}|${window.current.to}|${segment}`, async () =>
    parseEvents(await post("Google Analytics", ga4BatchUrl(property), eventsRequest(window, segment), ga4)),
  );
}

/** Just the list of events the site sent and their counts: what Settings › Conversion needs. */
export async function fetchEventList(window: ReportWindow): Promise<EventsData> {
  const ga4 = await analyticsAccess();
  const property = ga4.property;
  return cached(`ga4-event-list|${property}|${window.current.from}|${window.current.to}`, async () =>
    parseEvents(await post("Google Analytics", ga4BatchUrl(property), eventListRequest(window), ga4)),
  );
}

/** Visits from social networks to the website, in one GA4 batch call. */
export async function fetchSocialTraffic(window: ReportWindow): Promise<SocialTraffic> {
  const ga4 = await analyticsAccess();
  const property = ga4.property;
  return cached(`ga4-social|${property}|${window.current.from}|${window.current.to}`, async () =>
    parseSocial(await post("Google Analytics", ga4BatchUrl(property), socialRequest(window), ga4)),
  );
}

/** Visits from AI assistants (ChatGPT, Perplexity...) by assistant, both periods, in one GA4 report. */
export async function fetchAiVisits(window: ReportWindow): Promise<AiVisits> {
  const ga4 = await analyticsAccess();
  const property = ga4.property;
  const url = `https://analyticsdata.googleapis.com/v1beta/properties/${property}:runReport`;
  return cached(`ga4-ai-visits|${property}|${window.current.from}|${window.current.to}`, async () =>
    parseAiVisits(await post("Google Analytics", url, aiVisitsRequest(window), ga4)),
  );
}

/** One Search Console row for the AI agents: the dimension values in request order, and the figures. */
export interface SearchConsoleRow {
  keys: string[];
  clicks: number;
  impressions: number;
  /** Average position, unrounded. */
  position: number;
}

/**
 * Raw Search Console rows for the agents (not cached: an agent run reads
 * once and stores what it found). Up to 25,000 rows, Google's maximum.
 */
export async function fetchSearchConsoleRows(
  range: { from: string; to: string },
  dimensions: readonly ("query" | "page")[],
  rowLimit = 25_000,
): Promise<SearchConsoleRow[]> {
  const access = await searchConsoleAccess();
  const url = `https://www.googleapis.com${searchConsolePath(access.site)}`;
  const body = await post<{ rows?: { keys?: string[]; clicks?: number; impressions?: number; position?: number }[] }>(
    "Search Console",
    url,
    { startDate: range.from, endDate: range.to, type: "web", dimensions, rowLimit: Math.min(rowLimit, 25_000), dataState: "final" },
    access,
  );
  return (body?.rows ?? [])
    .filter((row) => Array.isArray(row.keys) && row.keys.length === dimensions.length)
    .map((row) => ({ keys: row.keys!, clicks: Math.round(row.clicks ?? 0), impressions: Math.round(row.impressions ?? 0), position: row.position ?? 0 }));
}
