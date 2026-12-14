"use client";

import { useMemo, useState } from "react";
import { ColumnChart } from "@/components/charts/column-chart";
import { RankedBars } from "@/components/charts/ranked-bars";
import { DataTable, type Column } from "@/components/data/data-table";
import { MetricCard, MetricGrid } from "@/components/data/metric-card";
import { Panel } from "@/components/data/panel";
import { StatusBadge } from "@/components/data/status-badge";
import type { DateRange } from "@/lib/date-range";
import type { EventsData, KeyEventPage, ReportWindow, SiteEvent, SourceResult } from "@/lib/data/google";
import { formatNumber, formatPercent } from "@/lib/format";
import type { BucketUnit } from "@/lib/period-buckets";
import { AUTOMATIC_EVENTS, eventLabel, isAdsCopy } from "@/server/google/events";
import { tileChange } from "@/features/traffic/delta";
import { shortenMiddle } from "@/features/traffic/paths";
import { SourceIssueCard } from "@/features/traffic/source-issue-card";
import { windowNote } from "@/features/traffic/trend";
import { visitsTrend } from "@/features/traffic/visits-trend";
import { ToolbarTextButton } from "@/features/leads/lead-ui";
import { trafficSegmentLabel, trafficSegmentPhrase, type TrafficSegment } from "@/lib/traffic-segment";

const BY_UNIT: Record<BucketUnit, string> = { day: "By day", week: "By week", month: "By month" };
/** Pages shown; the full list is in GA4. */
const TOP_PAGES = 10;

/** "+12%", "−40%", "New" or "—": this period against the one before. */
function change(current: number, previous: number): { text: string; tone: "up" | "down" | "flat" } {
  if (previous === 0) return current > 0 ? { text: "New", tone: "up" } : { text: "—", tone: "flat" };
  const percent = ((current - previous) / previous) * 100;
  if (Math.round(percent) === 0) return { text: "0%", tone: "flat" };
  return { text: `${percent > 0 ? "+" : "−"}${formatPercent(Math.abs(percent), 0)}`, tone: percent > 0 ? "up" : "down" };
}

const EVENT_COLUMNS: Column<SiteEvent>[] = [
  {
    id: "event",
    header: "Event",
    sortValue: (event) => eventLabel(event.name),
    cell: (event) => (
      <div className="flex min-w-[200px] flex-col leading-[1.35]">
        <span className="flex flex-wrap items-center gap-2 font-medium text-ink">
          {eventLabel(event.name)}
          {event.current.keyEvents > 0 || event.previous.keyEvents > 0 ? (
            isAdsCopy(event.name) ? (
              <StatusBadge tone="neutral" label="Google Ads copy, not counted" variant="tag" />
            ) : (
              <StatusBadge tone="good" label="Form submission" variant="tag" />
            )
          ) : null}
        </span>
        <span className="font-mono text-[11px] text-ink-quiet">{event.name}</span>
      </div>
    ),
  },
  {
    id: "count",
    header: "Times",
    align: "right",
    sortValue: (event) => event.current.count,
    cell: (event) => <b className="font-semibold tabular-nums">{formatNumber(event.current.count)}</b>,
  },
  {
    id: "people",
    header: "People",
    align: "right",
    hideBelow: "sm",
    sortValue: (event) => event.current.people,
    cell: (event) => <span className="tabular-nums">{formatNumber(event.current.people)}</span>,
  },
  {
    id: "change",
    header: "vs. previous period",
    align: "right",
    hideBelow: "md",
    sortValue: (event) => event.current.count - event.previous.count,
    cell: (event) => {
      const { text, tone } = change(event.current.count, event.previous.count);
      return (
        <span
          className={
            tone === "up" ? "font-medium text-tone-good-fg" : tone === "down" ? "font-medium text-tone-critical-fg" : "text-ink-quiet"
          }
        >
          {text}
        </span>
      );
    },
  },
];

const PAGE_COLUMNS: Column<KeyEventPage>[] = [
  {
    id: "page",
    header: "Page",
    cell: (row) => (
      <span className="font-medium text-ink" title={row.path}>
        {row.path === "/" ? "/ (home page)" : shortenMiddle(row.path)}
      </span>
    ),
  },
  {
    id: "forms",
    header: "Form submissions",
    align: "right",
    cell: (row) => <b className="font-semibold tabular-nums">{formatNumber(row.keyEvents)}</b>,
  },
];

/**
 * What visitors did on the site, from GA4: form submissions (GA4 key events)
 * first, then every other event the site sends. Follows the topbar period,
 * compared with the period before, and the topbar traffic filter.
 */
export function EventsView({
  range,
  window,
  events,
  segment,
}: {
  range: DateRange;
  window: ReportWindow | null;
  events: SourceResult<EventsData>;
  segment: TrafficSegment;
}) {
  const [showAutomatic, setShowAutomatic] = useState(false);
  const data = events.status === "ok" ? events.data : null;

  const tableRows = useMemo(
    () => (data?.events ?? []).filter((event) => showAutomatic || !AUTOMATIC_EVENTS.has(event.name)),
    [data, showAutomatic],
  );

  if (events.status !== "ok" || !window || !data) {
    return events.status !== "ok" ? <SourceIssueCard title="Google Analytics 4" source={events} /> : null;
  }

  const { keyEventTotals, daily, pages } = data;
  const fromSegment = trafficSegmentPhrase(segment);
  const segmentNote = segment === "all" ? "" : ` · ${trafficSegmentLabel(segment)} only`;
  const byName = new Map(data.events.map((event) => [event.name, event]));
  const hasPrior = data.events.some((event) => event.previous.count > 0);
  const tile = (name: string) => {
    const event = byName.get(name);
    const current = event?.current.count ?? 0;
    const previous = event?.previous.count ?? 0;
    return { value: formatNumber(current), ...tileChange("percent", current, previous, hasPrior) };
  };

  const formEvents = data.events.filter((event) => event.current.keyEvents > 0);
  const adsCopies = formEvents.filter((event) => isAdsCopy(event.name));
  const automaticCount = data.events.filter((event) => AUTOMATIC_EVENTS.has(event.name)).length;
  const { unit, columns } = visitsTrend(
    daily.map((day) => ({ date: day.date, visits: day.keyEvents, searchAndAi: day.keyEvents })),
    range,
    window.current.to,
  );

  return (
    <>
      <MetricGrid>
        <MetricCard
          tone="green"
          label="Form submissions"
          value={formatNumber(keyEventTotals.current)}
          {...tileChange("percent", keyEventTotals.current, keyEventTotals.previous, hasPrior)}
        />
        <MetricCard tone="blue" label="Contact link clicks" {...tile("contact_link_click")} />
        <MetricCard label="Outbound link clicks" {...tile("outbound_link_click")} />
        <MetricCard label="Video plays" {...tile("video_start")} />
      </MetricGrid>

      <Panel title="Form submissions over time" description={`${BY_UNIT[unit]} · ${windowNote(window)}${segmentNote}`}>
        {columns.every((column) => column.visits === 0) ? (
          <p className="py-6 text-[13px] text-ink-quiet">No form submissions{fromSegment} in this period.</p>
        ) : (
          <ColumnChart
            height={170}
            label={`Form submissions ${BY_UNIT[unit].toLowerCase()}`}
            data={columns.map((column) => ({ label: column.label, value: column.visits, partial: column.partial }))}
          />
        )}
      </Panel>

      <div className="grid grid-cols-1 items-start gap-4 min-[1100px]:grid-cols-2">
        <Panel
          title="Form submissions by type"
          description={
            adsCopies.length > 0
              ? "The site's own form events are counted. Google Ads' conversion tag fires on the same thank-you page, so its copy (grey) is shown but not added."
              : "The events GA4 counts as key events."
          }
        >
          {formEvents.length === 0 ? (
            <p className="py-6 text-[13px] text-ink-quiet">No form submissions{fromSegment} in this period.</p>
          ) : (
            <RankedBars
              label="Form submissions by type"
              labelWidth={200}
              rows={formEvents.map((event) => ({
                label: eventLabel(event.name),
                value: event.current.keyEvents,
                display: formatNumber(event.current.keyEvents),
                secondary: isAdsCopy(event.name) ? "copy" : undefined,
                muted: isAdsCopy(event.name),
              }))}
            />
          )}
        </Panel>
        <Panel flush title="Pages that led to form submissions" description={`The first page people saw on visits${fromSegment} that ended in a form`}>
          <DataTable
            bare
            caption="Landing pages by form submissions"
            columns={PAGE_COLUMNS}
            rows={pages.slice(0, TOP_PAGES)}
            getRowId={(row) => row.path}
            pageSize={TOP_PAGES}
            emptyTitle={`No form submissions${fromSegment} in this period`}
            emptyDescription="Pick a longer period at the top."
          />
        </Panel>
      </div>

      <Panel
        flush
        id="all-events"
        title="All events"
        description={`Everything the site reports to GA4 in this period${fromSegment}, most frequent first`}
        actions={
          automaticCount > 0 ? (
            <ToolbarTextButton onClick={() => setShowAutomatic((value) => !value)}>
              {showAutomatic ? `Hide automatic events (${automaticCount})` : `Show automatic events (${automaticCount})`}
            </ToolbarTextButton>
          ) : null
        }
      >
        <DataTable
          bare
          caption="Website events"
          columns={EVENT_COLUMNS}
          rows={tableRows}
          getRowId={(event) => event.name}
          defaultSort={{ columnId: "count", direction: "desc" }}
          pageSize={25}
          emptyTitle={`No events${fromSegment} in this period`}
          emptyDescription="Pick a longer period at the top."
        />
      </Panel>
    </>
  );
}
