import { isAdsCopy, type SiteEvent } from "@/server/google/events";

/**
 * Key events: the Google Analytics events that count as conversions on the
 * Conversion page. Chosen in Settings › Conversion and kept in the dashboard
 * (GA4's own key events are not changed). Until someone chooses, GA4's own key
 * events count, without the Google Ads copies of them. Pure: tested in
 * key-events.test.ts.
 */

/** Where the choice is kept, in application_setting. */
export const KEY_EVENTS_SETTING = "conversion.key-events";
/** How far back Settings looks to list the events the site sends. */
export const KEY_EVENT_LOOKBACK_DAYS = 90;
const MAX_KEY_EVENTS = 100;
/** GA4 event names: letters, digits and underscores (a few extra characters allowed for safety). */
const EVENT_NAME = /^[A-Za-z0-9_\-.:]{1,100}$/;

/** GA4's own key events, without the Google Ads copies: what counts until someone chooses. */
export function defaultKeyEvents(events: readonly SiteEvent[]): string[] {
  return events
    .filter((event) => (event.current.keyEvents > 0 || event.previous.keyEvents > 0) && !isAdsCopy(event.name))
    .map((event) => event.name);
}

/** A stored or submitted choice, cleaned: unique valid names, or null when it is not a list. */
export function parseKeyEvents(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const names = value.filter((name): name is string => typeof name === "string" && EVENT_NAME.test(name));
  return [...new Set(names)].slice(0, MAX_KEY_EVENTS);
}

export interface KeyEventRow {
  name: string;
  current: number;
  previous: number;
}

/** The chosen events' counts for a period, most first. A chosen event the site did not send shows as 0. */
export function keyEventRows(events: readonly SiteEvent[], chosen: readonly string[]): KeyEventRow[] {
  const byName = new Map(events.map((event) => [event.name, event]));
  return chosen
    .map((name) => ({ name, current: byName.get(name)?.current.count ?? 0, previous: byName.get(name)?.previous.count ?? 0 }))
    .sort((a, b) => b.current - a.current || a.name.localeCompare(b.name));
}
