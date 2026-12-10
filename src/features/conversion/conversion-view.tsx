import { MetricCard, MetricGrid } from "@/components/data/metric-card";
import { Panel } from "@/components/data/panel";
import { PeriodLink } from "@/components/layout/period-link";
import { StatusBadge } from "@/components/data/status-badge";
import { percentOf, WAITING_DAYS, type Conversion, type WaitingLead } from "@/lib/domain/conversion";
import type { KeyEventRow } from "@/lib/domain/key-events";
import { eventLabel } from "@/server/google/events";
import { formatDate, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Website visits for the period, from Google Analytics; null when they could not be loaded. */
export interface Visits {
  current: number;
  /** Why there are no visits, when there are none. */
  issue: string | null;
}

/** The key events chosen in Settings › Conversion, counted for the period; or why they could not be. */
export type KeyEventsBlock =
  | { status: "ok"; rows: KeyEventRow[]; custom: boolean }
  | { status: "issue"; message: string };

function changeText(current: number, previous: number): { text: string; tone: string } {
  if (previous === 0) return current > 0 ? { text: "New", tone: "text-tone-good-fg" } : { text: "—", tone: "text-ink-quiet" };
  const change = Math.round(((current - previous) / previous) * 100);
  if (change === 0) return { text: "No change", tone: "text-ink-quiet" };
  return { text: `${change > 0 ? "▲" : "▼"} ${Math.abs(change)}%`, tone: change > 0 ? "text-tone-good-fg" : "text-tone-critical-fg" };
}

/** The Key events panel: each chosen event's count, its change, and a bar against the biggest. */
function KeyEventsPanel({ block, visits, periodText }: { block: KeyEventsBlock; visits: Visits; periodText: string }) {
  const settingsLink = (
    <PeriodLink href="/settings/conversion" className="text-[13px] font-medium text-primary hover:underline">
      Choose key events
    </PeriodLink>
  );
  if (block.status === "issue") {
    return (
      <Panel title="Key events" description="From Google Analytics" actions={settingsLink}>
        <p className="py-2 text-[13px] text-ink-quiet">Google Analytics could not be read: {block.message}</p>
      </Panel>
    );
  }
  const total = block.rows.reduce((sum, row) => sum + row.current, 0);
  const previousTotal = block.rows.reduce((sum, row) => sum + row.previous, 0);
  const max = Math.max(1, ...block.rows.map((row) => row.current));
  const totalChange = changeText(total, previousTotal);
  return (
    <Panel
      title="Key events"
      description={`${block.custom ? "Chosen in Settings › Conversion" : "GA4's own key events, until some are chosen in Settings"} · ${periodText}`}
      actions={settingsLink}
    >
      {block.rows.length === 0 ? (
        <p className="py-2 text-[13px] text-ink-quiet">No key events chosen yet. Choose the events that count as conversions in Settings › Conversion.</p>
      ) : (
        <div className="flex flex-col gap-4">
          <p className="rounded-lg border border-line bg-surface-subtle px-3.5 py-2.5 text-[13px] text-ink-body">
            <b className="font-semibold text-ink">{formatNumber(total)} key events</b> in this period
            {visits.issue ? null : (
              <>
                {" "}
                from {formatNumber(visits.current)} visits: <b className="font-semibold text-tone-good-fg">{rate(total, visits.current)}</b>
              </>
            )}
            <span className={cn("ml-1 font-medium", totalChange.tone)}> · {totalChange.text} vs. the period before</span>
          </p>
          <ul className="flex flex-col gap-3">
            {block.rows.map((row) => {
              const change = changeText(row.current, row.previous);
              return (
                <li key={row.name} className="grid grid-cols-[minmax(0,220px)_minmax(0,1fr)_auto] items-center gap-3">
                  <span className="flex min-w-0 flex-col leading-tight">
                    <span className="truncate text-[13px] font-medium text-ink" title={eventLabel(row.name)}>
                      {eventLabel(row.name)}
                    </span>
                    <span className="truncate font-mono text-[11px] text-ink-quiet">{row.name}</span>
                  </span>
                  <span className="h-2 overflow-hidden rounded-full bg-bar-track">
                    <span className="block h-full rounded-full bg-bar" style={{ width: `${Math.round((row.current / max) * 100)}%` }} />
                  </span>
                  <span className="flex min-w-28 items-baseline justify-end gap-2 text-[13px] tabular-nums">
                    <b className="font-semibold">{formatNumber(row.current)}</b>
                    <span className={cn("text-xs", change.tone)}>{change.text}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </Panel>
  );
}

/** "0.12%", "4.5%", "12%": small rates keep their decimals so they never read as 0. */
function rate(part: number, whole: number): string {
  if (whole <= 0) return "—";
  const value = (part / whole) * 100;
  if (value === 0) return "0%";
  return `${value < 1 ? value.toFixed(2) : value < 10 ? value.toFixed(1) : Math.round(value)}%`;
}

const percentText = (value: number | null) => (value === null ? "—" : `${value}%`);

/** One step of the way from submission to won deal: a progress bar against all submissions. */
function StepBar({ label, hint, count, total, previous, last }: { label: string; hint: string; count: number; total: number; previous: number | null; last: boolean }) {
  const share = percentOf(count, total) ?? 0;
  const fromPrevious = previous === null ? null : percentOf(count, previous);
  return (
    <li className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <span className="flex min-w-0 flex-col">
          <span className="text-sm font-semibold text-ink">{label}</span>
          <span className="text-xs text-ink-quiet">{hint}</span>
        </span>
        <span className="text-sm text-ink-body tabular-nums">
          <b className="text-[15px] font-semibold text-ink">{formatNumber(count)}</b>
          {total > 0 ? <span className="text-ink-quiet"> · {share}% of submissions</span> : null}
        </span>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={share}
        className="h-3 overflow-hidden rounded-full bg-bar-track"
      >
        <div className={last ? "h-full rounded-full bg-[#16A34A]" : "h-full rounded-full bg-bar"} style={{ width: `${share}%` }} />
      </div>
      {fromPrevious !== null && previous ? (
        <span className="text-[11px] text-ink-quiet">
          {fromPrevious}% of the step before ({formatNumber(count)} of {formatNumber(previous)})
        </span>
      ) : null}
    </li>
  );
}

/**
 * The Conversion page: how the period's website submissions became leads and
 * won deals, as tiles and progress bars. Dashboard records only, spam left out.
 */
export function ConversionView({
  data,
  periodText,
  visits,
  waiting,
  keyEvents,
}: {
  data: Conversion;
  periodText: string;
  visits: Visits;
  waiting: WaitingLead[];
  keyEvents: KeyEventsBlock;
}) {
  const leadRate = percentOf(data.leads, data.submissions);
  const winRate = percentOf(data.won, data.leads);
  const closed = data.won + data.lost;

  return (
    <>
      <MetricGrid>
        <MetricCard
          tone="green"
          label="Visit → form"
          value={visits.issue ? "—" : rate(data.submissions, visits.current)}
          detail={visits.issue ? "Visits not available" : `${formatNumber(data.submissions)} forms from ${formatNumber(visits.current)} visits`}
        />
        <MetricCard
          tone="blue"
          label="Submissions"
          value={formatNumber(data.submissions)}
          detail={data.spam > 0 ? `${formatNumber(data.spam)} spam left out` : "Spam left out"}
        />
        <MetricCard tone="amber" label="Became leads" value={formatNumber(data.leads)} detail={`${percentText(leadRate)} of submissions`} />
        <MetricCard
          label="Won"
          value={formatNumber(data.won)}
          detail={`${percentText(winRate)} of leads${closed > 0 ? ` · ${formatNumber(data.lost)} lost` : ""}`}
        />
      </MetricGrid>

      <KeyEventsPanel block={keyEvents} visits={visits} periodText={periodText} />

      <Panel title="From submission to won" description={`How far this period's submissions got · ${periodText}`}>
        <p className="mb-4 rounded-lg border border-line bg-surface-subtle px-3.5 py-2.5 text-[13px] text-ink-body">
          {visits.issue ? (
            <>Website visits could not be loaded: {visits.issue}</>
          ) : (
            <>
              <b className="font-semibold text-ink">{formatNumber(visits.current)} visits</b> to the website, and{" "}
              <b className="font-semibold text-ink">{formatNumber(data.submissions)}</b> sent a form:{" "}
              <b className="font-semibold text-tone-good-fg">{rate(data.submissions, visits.current)}</b> of visits.
            </>
          )}
        </p>
        {data.submissions === 0 ? (
          <p className="py-2 text-[13px] text-ink-quiet">No submissions in this period. Pick a longer period at the top right.</p>
        ) : (
          <ol className="flex flex-col gap-5 py-1">
            {data.steps.map((step, index) => (
              <StepBar
                key={step.id}
                label={step.label}
                hint={step.hint}
                count={step.count}
                total={data.submissions}
                previous={index === 0 ? null : data.steps[index - 1]!.count}
                last={step.id === "won"}
              />
            ))}
          </ol>
        )}
      </Panel>

      <div className="grid grid-cols-1 items-start gap-4 min-[1100px]:grid-cols-2">
        <Panel flush title="Which source converts" description='By the "How did you find us?" answer on the form'>
          {data.bySource.length === 0 ? (
            <p className="px-5 py-4 text-[13px] text-ink-quiet">No submissions in this period.</p>
          ) : (
            <div className="scroll-thin overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="border-b border-line bg-surface-subtle text-xs text-ink-quiet">
                    <th scope="col" className="px-5 py-2.5 text-left font-medium">Source</th>
                    <th scope="col" className="px-3 py-2.5 text-right font-medium">Submissions</th>
                    <th scope="col" className="px-3 py-2.5 text-right font-medium">Leads</th>
                    <th scope="col" className="px-3 py-2.5 text-right font-medium">Won</th>
                    <th scope="col" className="w-[140px] px-5 py-2.5 text-left font-medium">Lead rate</th>
                  </tr>
                </thead>
                <tbody>
                  {data.bySource.map((row) => {
                    const share = percentOf(row.leads, row.submissions) ?? 0;
                    return (
                      <tr key={row.source} className="border-b border-line-soft last:border-0">
                        <th scope="row" className="px-5 py-3 text-left font-medium text-ink">
                          {row.source}
                        </th>
                        <td className="px-3 py-3 text-right tabular-nums">{formatNumber(row.submissions)}</td>
                        <td className="px-3 py-3 text-right tabular-nums">{formatNumber(row.leads)}</td>
                        <td className={cn("px-3 py-3 text-right tabular-nums", row.won > 0 && "font-semibold text-tone-good-fg")}>
                          {formatNumber(row.won)}
                        </td>
                        <td className="px-5 py-3">
                          <span className="flex items-center gap-2">
                            <span className="h-2 flex-1 overflow-hidden rounded-full bg-bar-track">
                              <span className="block h-full rounded-full bg-bar" style={{ width: `${share}%` }} />
                            </span>
                            <span className="w-9 text-right text-xs text-ink-body tabular-nums">{share}%</span>
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <Panel
          flush
          title="Leads waiting for first contact"
          description={`In Backlog or First Contact for ${WAITING_DAYS} days or more, longest first · any date`}
          actions={waiting.length > 0 ? <StatusBadge tone="warning" label={`${waiting.length} waiting`} /> : null}
        >
          {waiting.length === 0 ? (
            <p className="px-5 py-4 text-[13px] text-ink-quiet">Every lead has been contacted within {WAITING_DAYS} days. Nothing is waiting.</p>
          ) : (
            <ul>
              {waiting.slice(0, 10).map((lead) => (
                <li key={lead.id} className="border-b border-line-soft last:border-0">
                  <PeriodLink href={`/leads/${lead.id}`} className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-surface-subtle">
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate text-sm font-medium text-ink">{lead.name}</span>
                      <span className="truncate text-xs text-ink-quiet">
                        {lead.source} · {lead.formName} · lead since {formatDate(lead.since)}
                      </span>
                    </span>
                    <StatusBadge tone={lead.days >= 7 ? "critical" : "warning"} label={`${lead.days} days`} />
                  </PeriodLink>
                </li>
              ))}
              {waiting.length > 10 ? (
                <li className="px-5 py-2.5 text-xs text-ink-quiet">and {waiting.length - 10} more waiting on the Leads board</li>
              ) : null}
            </ul>
          )}
        </Panel>
      </div>

      <Panel
        title="Leads by stage"
        description={`Where this period's leads are on the Leads board now · ${formatNumber(data.inProgress)} in progress`}
        actions={
          <PeriodLink href="/leads/pipeline" className="text-[13px] font-medium text-primary hover:underline">
            Open the board
          </PeriodLink>
        }
      >
        {data.stages.length === 0 ? (
          <p className="py-2 text-[13px] text-ink-quiet">No leads in this period.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {data.stages.map(({ column, count }) => (
              <li key={column.id} className="grid grid-cols-[minmax(0,180px)_minmax(0,1fr)_auto] items-center gap-3">
                <span className="flex min-w-0 items-center gap-2 text-[13px] text-ink-body">
                  <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: column.color }} />
                  <span className="truncate" title={column.name}>
                    {column.name}
                  </span>
                </span>
                <span className="h-2 overflow-hidden rounded-full bg-bar-track">
                  <span
                    className="block h-full rounded-full"
                    style={{ width: `${percentOf(count, data.leads) ?? 0}%`, background: column.color }}
                  />
                </span>
                <span className="min-w-14 text-right text-[13px] tabular-nums">
                  <b className="font-semibold">{formatNumber(count)}</b>
                  <span className="text-ink-quiet"> · {percentText(percentOf(count, data.leads))}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  );
}
