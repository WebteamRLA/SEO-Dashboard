import type { ISODate } from "@/lib/types";
import { trafficSegmentChannels, type TrafficSegment } from "@/lib/traffic-segment";
import type { Comparison, ReportWindow } from "./reports";

/**
 * Pure GA4 request builder and parser for the Events page: every event the
 * site sends (form submissions, clicks, video plays...), key events by day,
 * and the landing pages that led to key events. No network: tested in
 * events.test.ts.
 */

interface Ga4Row {
  dimensionValues?: { value?: string }[];
  metricValues?: { value?: string }[];
}
type Ga4Batch = { reports?: { rows?: Ga4Row[] }[] } | null;

const dim = (row: Ga4Row, index: number) => row.dimensionValues?.[index]?.value ?? "";
const num = (row: Ga4Row, index: number) => Number(row.metricValues?.[index]?.value ?? 0) || 0;

export interface EventCounts {
  /** Times the event happened. */
  count: number;
  /** People it happened for. */
  people: number;
  /** Of `count`, how many were key events (GA4 conversions). */
  keyEvents: number;
}

export interface SiteEvent {
  /** GA4's event name, e.g. contact_page_form_submit. */
  name: string;
  current: EventCounts;
  previous: EventCounts;
}

export interface KeyEventDay {
  date: ISODate;
  keyEvents: number;
}

export interface KeyEventPage {
  /** Landing page path as GA4 records it. */
  path: string;
  keyEvents: number;
}

export interface EventsData {
  /** Most frequent first, current period. */
  events: SiteEvent[];
  /** Form submissions, both periods: key events, Google Ads copies left out. */
  keyEventTotals: Comparison<number>;
  /** Current period, one row per day GA4 reported, in date order. */
  daily: KeyEventDay[];
  /** Current period, landing pages with at least one key event, most first. */
  pages: KeyEventPage[];
}

/**
 * Google Ads conversion tags ("ads_conversion_SUBMIT_LEAD_FORM_1") fire on the
 * same thank-you page as the site's own form event, so each submission is a key
 * event twice. They are shown, but never counted as form submissions.
 */
export const ADS_COPY_PREFIX = "ads_conversion_";

export function isAdsCopy(name: string): boolean {
  return name.toLowerCase().startsWith(ADS_COPY_PREFIX);
}

/** GA4 filter leaving out the Google Ads copies, for reports that count form submissions. */
const notAdsCopy = {
  notExpression: {
    filter: { fieldName: "eventName", stringFilter: { matchType: "BEGINS_WITH", value: ADS_COPY_PREFIX, caseSensitive: false } },
  },
};

type Ga4Filter = Record<string, unknown>;

/** GA4 filter keeping the visits in a traffic segment, or null for all traffic. */
function segmentFilter(segment: TrafficSegment): Ga4Filter | null {
  const channels = trafficSegmentChannels(segment);
  if (!channels) return null;
  return { filter: { fieldName: "sessionDefaultChannelGroup", inListFilter: { values: [...channels] } } };
}

/** Every given filter must hold; undefined when there is none. */
function allOf(...filters: (Ga4Filter | null)[]): Ga4Filter | undefined {
  const kept = filters.filter((filter): filter is Ga4Filter => filter !== null);
  if (kept.length === 0) return undefined;
  return kept.length === 1 ? kept[0] : { andGroup: { expressions: kept } };
}

/** GA4 sends these on every visit by itself; they say nothing about what people did. */
export const AUTOMATIC_EVENTS = new Set(["page_view", "session_start", "first_visit", "user_engagement"]);

/** Plain names for the events RLA's site sends. Unknown ones are spelled out from their GA4 name. */
const EVENT_LABELS: Record<string, string> = {
  contact_page_form_submit: "Contact form submitted",
  ads_conversion_SUBMIT_LEAD_FORM_1: "Lead form submitted (Google Ads)",
  form_submit: "Form submitted",
  form_start: "Form started",
  generate_lead: "Lead generated",
  contact_link_click: "Contact link clicked",
  outbound_link_click: "Outbound link clicked",
  click: "Link clicked",
  file_download: "File downloaded",
  video_start: "Video started",
  video_progress: "Video watched partly",
  video_complete: "Video watched to the end",
  read_article: "Article read",
  view_search_results: "Site search",
  scroll: "Scrolled to the bottom",
  page_view: "Page viewed",
  session_start: "Visit started",
  first_visit: "First visit",
  user_engagement: "Engaged with a page",
};

/** "contact_page_form_submit" → "Contact page form submit", unless it has a plain name. */
export function eventLabel(name: string): string {
  if (EVENT_LABELS[name]) return EVENT_LABELS[name];
  const words = name.replace(/[_-]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").trim().toLowerCase();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : name;
}

function ranges(window: ReportWindow) {
  return [
    { startDate: window.current.from, endDate: window.current.to, name: "current" },
    { startDate: window.previous.from, endDate: window.previous.to, name: "previous" },
  ];
}

/**
 * One batchRunReports body:
 * 0. every event by name, both periods: count, people, key events;
 * 1. key events per day, current period;
 * 2. landing pages by key events, current period.
 * 1 and 2 leave out the Google Ads copies, so each submission counts once.
 * A traffic segment other than "all" limits all three to visits from its channels.
 */
export function eventsRequest(window: ReportWindow, segment: TrafficSegment = "all") {
  const current = [{ startDate: window.current.from, endDate: window.current.to }];
  const bySegment = segmentFilter(segment);
  const forms = allOf(notAdsCopy, bySegment);
  return {
    requests: [
      {
        dateRanges: ranges(window),
        dimensions: [{ name: "eventName" }],
        metrics: [{ name: "eventCount" }, { name: "totalUsers" }, { name: "keyEvents" }],
        ...(bySegment ? { dimensionFilter: bySegment } : {}),
        limit: 200,
      },
      {
        dateRanges: current,
        dimensions: [{ name: "date" }],
        metrics: [{ name: "keyEvents" }],
        dimensionFilter: forms,
        limit: 400,
      },
      {
        dateRanges: current,
        dimensions: [{ name: "landingPage" }],
        metrics: [{ name: "keyEvents" }],
        dimensionFilter: forms,
        metricFilter: { filter: { fieldName: "keyEvents", numericFilter: { operation: "GREATER_THAN", value: { int64Value: "0" } } } },
        orderBys: [{ metric: { metricName: "keyEvents" }, desc: true }],
        limit: 25,
      },
    ],
  };
}

/** Only report 0 of eventsRequest: every event by name, both periods. Lighter, for Settings. */
export function eventListRequest(window: ReportWindow) {
  return { requests: eventsRequest(window).requests.slice(0, 1) };
}

const ga4Date = (value: string): ISODate => `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`;

export function parseEvents(body: unknown): EventsData {
  const [eventsReport, dailyReport, pagesReport] = (body as Ga4Batch)?.reports ?? [];

  const empty = (): EventCounts => ({ count: 0, people: 0, keyEvents: 0 });
  const byName = new Map<string, SiteEvent>();
  const keyEventTotals = { current: 0, previous: 0 };
  for (const row of eventsReport?.rows ?? []) {
    const name = dim(row, 0);
    if (!name) continue;
    // With two date ranges GA4 appends a "dateRange" dimension holding each range's name.
    const period = dim(row, 1) === "previous" ? "previous" : "current";
    const event = byName.get(name) ?? { name, current: empty(), previous: empty() };
    event[period].count += num(row, 0);
    event[period].people += num(row, 1);
    event[period].keyEvents += num(row, 2);
    if (!isAdsCopy(name)) keyEventTotals[period] += num(row, 2);
    byName.set(name, event);
  }
  const events = [...byName.values()]
    .filter((event) => event.current.count > 0 || event.previous.count > 0)
    .sort((a, b) => b.current.count - a.current.count || a.name.localeCompare(b.name));

  const daily = (dailyReport?.rows ?? [])
    .map((row) => ({ date: ga4Date(dim(row, 0)), keyEvents: num(row, 0) }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const pages = (pagesReport?.rows ?? [])
    .map((row) => ({ path: dim(row, 0), keyEvents: num(row, 0) }))
    .filter((row) => row.path && row.path !== "(not set)" && row.keyEvents > 0)
    .sort((a, b) => b.keyEvents - a.keyEvents || a.path.localeCompare(b.path));

  return { events, keyEventTotals, daily, pages };
}
