import "server-only";
import { addDays, type DateRange } from "@/lib/date-range";
import { defaultKeyEvents, KEY_EVENT_LOOKBACK_DAYS } from "@/lib/domain/key-events";
import type { ISODate } from "@/lib/types";
import { requireSessionUser } from "@/server/auth/session";
import { getSavedKeyEvents } from "@/server/conversion/key-events";
import type { EventsData } from "@/server/google/events";
import type { ReportWindow } from "@/server/google/reports";
import { getEventList, getEvents, type SourceResult } from "./google";

export interface KeyEventChoice {
  /** The events that count as key events. */
  chosen: string[];
  /** False until someone saves a choice: GA4's own key events count until then. */
  custom: boolean;
}

function choiceFrom(saved: string[] | null, events: SourceResult<EventsData>): KeyEventChoice {
  if (saved) return { chosen: saved, custom: true };
  return { chosen: events.status === "ok" ? defaultKeyEvents(events.data.events) : [], custom: false };
}

/** Settings › Conversion: every event the site sent in the last 90 days, and which count as key events. */
export async function getKeyEventSettings(today: ISODate): Promise<{
  events: SourceResult<EventsData>;
  choice: KeyEventChoice;
  /** GA4's own key events, shown as a hint next to each event. */
  ga4KeyEvents: string[];
  canEdit: boolean;
  lookback: DateRange;
}> {
  const user = await requireSessionUser();
  const lookback = { from: addDays(today, -KEY_EVENT_LOOKBACK_DAYS), to: addDays(today, -1) };
  const [{ events }, saved] = await Promise.all([getEventList(lookback, today), getSavedKeyEvents()]);
  return {
    events,
    choice: choiceFrom(saved, events),
    ga4KeyEvents: events.status === "ok" ? events.data.events.filter((event) => event.current.keyEvents > 0).map((event) => event.name) : [],
    canEdit: user.role === "admin" || user.role === "manager",
    lookback,
  };
}

/** The Conversion page: the chosen key events' counts for the period and the one before. */
export async function getKeyEventCounts(
  range: DateRange,
  today: ISODate,
): Promise<{ window: ReportWindow | null; events: SourceResult<EventsData>; choice: KeyEventChoice }> {
  const [{ window, events }, saved] = await Promise.all([getEvents(range, today), getSavedKeyEvents()]);
  return { window, events, choice: choiceFrom(saved, events) };
}
