import Image from "next/image";
import type { ReactNode } from "react";
import { ArrowDown, ArrowUp, Check, Info } from "lucide-react";
import { percentChange } from "@/lib/domain/change";
import type { MonthlyReportData, ReportNotes } from "@/lib/data/reports";
import { formatRange, rangeDays } from "@/lib/date-range";
import { formatCurrency, formatDate, formatMonth, formatNumber, formatPercent } from "@/lib/format";
import { cn } from "@/lib/utils";
import { previousMonth, type ReportSection } from "@/server/reports/assemble";
import { eventLabel } from "@/features/traffic/trend";

/**
 * The monthly report laid out as the PDF it prints to: paper pages on a grey
 * canvas, as in the design's report preview. On screen each page is at least
 * one sheet tall; in print each page starts a new sheet, so the PDF has the
 * same pages. Real figures only: a section whose source failed says so.
 */

export const REPORT_PAGES = 4;

/* Building blocks ------------------------------------------------------- */

type Direction = "up" | "down" | "flat";

interface Delta {
  text: string;
  direction: Direction;
}

/** "13% vs. September", or null when there is nothing to compare with. Higher is better. */
function delta(current: number, previous: number, versus: string): Delta | null {
  const change = percentChange(current, previous);
  if (change === null) return null;
  if (change === 0) return { text: `Same as ${versus}`, direction: "flat" };
  return { text: `${Math.abs(change)}% vs. ${versus}`, direction: change > 0 ? "up" : "down" };
}

function DeltaLine({ value }: { value: Delta }) {
  const Icon = value.direction === "up" ? ArrowUp : ArrowDown;
  return (
    <span
      className={cn(
        "flex items-center gap-1 text-[11px] font-semibold",
        value.direction === "up" ? "text-tone-good-fg" : value.direction === "down" ? "text-tone-critical-fg" : "font-normal text-ink-quiet",
      )}
    >
      {value.direction === "flat" ? null : <Icon aria-hidden className="size-3" strokeWidth={2.6} />}
      {value.text}
    </span>
  );
}

function Tile({ label, value, suffix, note, change }: { label: string; value: string; suffix?: string; note?: string; change?: Delta | null }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-lg border border-line px-3.5 py-3">
      <span className="truncate text-[11px] text-ink-quiet">{label}</span>
      <span className="text-[22px] leading-[1.15] font-semibold text-ink tabular-nums">
        {value}
        {suffix ? <span className="text-[13px] font-medium text-ink-quiet">{suffix}</span> : null}
      </span>
      {change ? <DeltaLine value={change} /> : <span className="text-[11px] text-ink-quiet">{note ?? " "}</span>}
    </div>
  );
}

function Tiles({ columns, children }: { columns: 2 | 3 | 4; children: ReactNode }) {
  return (
    <div className={cn("grid grid-cols-2 gap-2.5", columns === 3 && "sm:grid-cols-3 print:grid-cols-3", columns === 4 && "sm:grid-cols-4 print:grid-cols-4")}>
      {children}
    </div>
  );
}

function Heading({ title, source }: { title: string; source?: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <h2 className="text-[15px] font-semibold text-ink">{title}</h2>
      {source ? <span className="text-[11px] text-ink-quiet">{source}</span> : null}
    </div>
  );
}

function Block({ children }: { children: ReactNode }) {
  return <section className="flex flex-col gap-3 break-inside-avoid">{children}</section>;
}

const Divider = () => <div aria-hidden className="h-px bg-line" />;

/** A section's content, or a short line saying why its source has nothing. */
function Sourced<T>({ section, children }: { section: ReportSection<T>; children: (data: T) => ReactNode }) {
  if (section.status === "ok") return <>{children(section.data)}</>;
  return (
    <p className="flex items-start gap-2 rounded-lg border border-line bg-surface-subtle px-3 py-2.5 text-xs text-ink-quiet">
      <Info aria-hidden className="mt-px size-3.5 shrink-0" />
      {section.status === "not-connected" ? `Not connected yet. ${section.message}` : section.status === "error" ? `Could not load this data. ${section.message}` : section.message}
    </p>
  );
}

/** A label, a bar scaled to the largest row, and a figure. */
function Bars({ caption, rows, labelWidth = 110 }: { caption?: string; rows: { label: string; value: number; display: string; strong?: boolean }[]; labelWidth?: number }) {
  const max = Math.max(1, ...rows.map((row) => row.value));
  if (rows.length === 0) return null;
  return (
    <div className="flex min-w-0 flex-col">
      {caption ? <span className="mb-1 text-[11px] text-ink-quiet">{caption}</span> : null}
      {rows.map((row) => (
        <div key={row.label} className="grid h-[26px] items-center gap-2 text-xs" style={{ gridTemplateColumns: `${labelWidth}px minmax(0,1fr) 96px` }}>
          <span className="truncate text-ink-body">{row.label}</span>
          <div className="h-[7px] rounded-[4px] bg-[#F3F4F6]">
            <div
              className={cn("h-full rounded-[4px]", row.strong ? "bg-[#0091FF]" : "bg-[#C4C9D1]")}
              style={{ width: `${Math.round((row.value / max) * 100)}%` }}
            />
          </div>
          <span className="text-right font-semibold tabular-nums">{row.display}</span>
        </div>
      ))}
    </div>
  );
}

/** A compact table: first column text, the rest right-aligned figures. */
function Rows({ columns, widths, rows, empty }: { columns: string[]; widths: string; rows: ReactNode[][]; empty: string }) {
  return (
    <div className="flex min-w-0 flex-col">
      <div className="grid h-6 items-center gap-x-2.5 text-[11px] text-ink-quiet" style={{ gridTemplateColumns: widths }}>
        {columns.map((column, index) => (
          <span key={column} className={index === 0 ? "truncate" : "text-right"}>
            {column}
          </span>
        ))}
      </div>
      <div className="border-b border-line-soft">
        {rows.length === 0 ? (
          <div className="flex min-h-9 items-center border-t border-line-soft text-xs text-ink-quiet">{empty}</div>
        ) : (
          rows.map((cells, rowIndex) => (
            <div
              key={rowIndex}
              className="grid min-h-7 items-center gap-x-2.5 border-t border-line-soft text-xs tabular-nums"
              style={{ gridTemplateColumns: widths }}
            >
              {cells.map((cell, index) => (
                <span key={index} className={index === 0 ? "truncate text-ink-body" : index === 1 ? "text-right font-semibold" : "text-right text-ink-body"}>
                  {cell}
                </span>
              ))}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function Ticks({ items }: { items: string[] }) {
  return (
    <ul className="flex flex-col gap-2">
      {items.map((item, index) => (
        <li key={index} className="flex gap-2 text-[12.5px] leading-normal text-ink-body">
          <span aria-hidden className="mt-px flex size-4 shrink-0 items-center justify-center rounded-full bg-[#DCFCE7] text-tone-good-fg">
            <Check className="size-2.5" strokeWidth={3} />
          </span>
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

function Sheet({ page, runningTitle, footer, children }: { page: number; runningTitle: string; footer?: string; children: ReactNode }) {
  return (
    <section
      aria-label={`Page ${page} of ${REPORT_PAGES}`}
      className={cn(
        "flex w-full max-w-[760px] flex-col rounded bg-white px-6 pt-10 pb-8 shadow-[0_1px_3px_#1118271A,0_8px_24px_#1118270F] sm:min-h-[984px] sm:px-16 sm:pt-12 sm:pb-9",
        "print:max-w-none print:min-h-0 print:rounded-none print:p-0 print:shadow-none",
        page < REPORT_PAGES && "print:break-after-page",
      )}
    >
      {page > 1 ? (
        <div className="mb-[22px] flex items-center justify-between gap-3 border-b border-line pb-3">
          <Image src="/rla-logo.svg" alt="Right Left Agency" width={96} height={19} className="h-auto w-24" />
          <span className="text-[11px] text-ink-quiet">{runningTitle}</span>
        </div>
      ) : null}
      <div className="flex flex-1 flex-col gap-[26px]">{children}</div>
      <div className="mt-4 flex justify-between gap-3 border-t border-line pt-3 text-[11px] text-ink-quiet">
        <span>{footer ?? runningTitle}</span>
        <span>
          Page {page} of {REPORT_PAGES}
        </span>
      </div>
    </section>
  );
}

/* Words ------------------------------------------------------------------ */

const lines = (text: string) =>
  text
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*[-*•]\s*/, "").trim())
    .filter(Boolean);

const plural = (count: number, one: string, many = `${one}s`) => `${formatNumber(count)} ${count === 1 ? one : many}`;

/** How the report names its period: a calendar month, or any other period from the topbar. */
export interface ReportWording {
  /** "October 2026" or "Nov 2 – Dec 1, 2026". */
  title: string;
  /** "Monthly report" or "SEO report". */
  kind: string;
  /** Small caps above the title. */
  eyebrow: string;
  /** In sentences: "in October 2026" / "over Nov 2 – Dec 1, 2026". */
  during: string;
  /** Short, after "vs.": "September" / "before". */
  versus: string;
  /** In sentences and headings: "September" / "the previous 30 days". */
  compared: string;
  /** "the month before" / "the period before". */
  before: string;
  /** "this month" / "this period". */
  span: string;
}

export function reportWording(data: Pick<MonthlyReportData, "month" | "range" | "periodLabel">): ReportWording {
  if (data.periodLabel) {
    const title = formatRange(data.range);
    const days = rangeDays(data.range);
    return {
      title,
      kind: "SEO report",
      eyebrow: `SEO report · ${data.periodLabel}`,
      during: `over ${title}`,
      versus: "before",
      compared: days === 1 ? "the day before" : `the previous ${days} days`,
      before: "the period before",
      span: "this period",
    };
  }
  const title = formatMonth(data.month);
  const previous = formatMonth(previousMonth(data.month)).split(" ")[0]!;
  return {
    title,
    kind: "Monthly report",
    eyebrow: "Monthly SEO report",
    during: `in ${title}`,
    versus: previous,
    compared: previous,
    before: "the month before",
    span: "this month",
  };
}

function trend(current: number, previous: number, before: string): string {
  const change = percentChange(current, previous);
  if (change === null) return "";
  if (change === 0) return `, the same as ${before}`;
  return `, ${change > 0 ? "up" : "down"} ${Math.abs(change)}% on ${before}`;
}

/** A plain-language paragraph from the figures, so the report always opens with a summary. */
export function summaryText(data: MonthlyReportData): string {
  const { during, before, title } = reportWording(data);
  const parts: string[] = [];
  if (data.traffic.status === "ok") {
    const { current, previous } = data.traffic.data.totals;
    parts.push(`Organic search brought ${plural(current.organicSessions, "visit")} to the site ${during}${trend(current.organicSessions, previous.organicSessions, before)}.`);
  } else if (data.search.status === "ok") {
    const { current, previous } = data.search.data.totals;
    parts.push(`Google sent ${plural(current.clicks, "click")} to the site ${during}${trend(current.clicks, previous.clicks, before)}.`);
  }
  if (data.leads.status === "ok") {
    const { genuine, organic, won, wonRevenue } = data.leads.data.current;
    const deals = won > 0 ? `${plural(won, "deal")} worth ${formatCurrency(wonRevenue)} ${won === 1 ? "was" : "were"} won` : "no deals were won";
    parts.push(
      genuine > 0
        ? `There ${genuine === 1 ? "was" : "were"} ${plural(genuine, "genuine lead")}, ${formatNumber(organic)} of them from organic search, and ${deals}.`
        : `No genuine leads came in, and ${deals}.`,
    );
  }
  if (data.work.status === "ok") {
    const { completed, open } = data.work.data;
    parts.push(`${plural(completed, "SEO task")} ${completed === 1 ? "was" : "were"} completed${open > 0 ? `, with ${formatNumber(open)} still open` : ""}.`);
  }
  return parts.length ? parts.join(" ") : `No figures could be loaded for ${title}.`;
}

/** Notes written for the month, or, when there are none, the clearest wins in the figures. */
function highlightsOf(data: MonthlyReportData, notes: ReportNotes, versus: string): string[] {
  const written = lines(notes.highlights);
  if (written.length) return written;
  const found: string[] = [];
  if (data.search.status === "ok") {
    const { totals, improved } = data.search.data;
    const best = improved[0];
    if (best?.position && best.positionChange && best.positionChange > 0) {
      found.push(`“${best.query}” moved up ${best.positionChange.toFixed(1)} places to position ${best.position.toFixed(1)} on Google.`);
    }
    const change = percentChange(totals.current.clicks, totals.previous.clicks);
    if (change !== null && change > 0) found.push(`Clicks from Google were up ${change}% on ${versus}.`);
  }
  if (data.leads.status === "ok" && data.leads.data.current.won > 0) {
    found.push(`${plural(data.leads.data.current.won, "deal")} won, worth ${formatCurrency(data.leads.data.current.wonRevenue)}.`);
  }
  if (data.traffic.status === "ok") {
    const { current, previous } = data.traffic.data.totals;
    const change = percentChange(current.organicSessions, previous.organicSessions);
    if (change !== null && change > 0) found.push(`Visits from organic search were up ${change}% on ${versus}.`);
  }
  return found.slice(0, 3);
}

const pathOf = (url: string) => {
  try {
    const path = new URL(url).pathname;
    return path === "/" ? "/ (home page)" : path;
  } catch {
    return url;
  }
};

/* The document ----------------------------------------------------------- */

export function ReportDocument({
  data,
  notes,
  statusLabel,
}: {
  data: MonthlyReportData;
  notes: ReportNotes;
  /** "Draft" or "Final", shown under the title. */
  statusLabel: string;
}) {
  const words = reportWording(data);
  const { versus, span } = words;
  const runningTitle = `Right Left Agency · ${words.kind} · ${words.title}`;
  const highlights = highlightsOf(data, notes, words.compared);
  const missed = lines(notes.missed);
  const next = lines(notes.nextMonth);

  return (
    <div
      role="region"
      aria-label="Report preview"
      className="flex flex-col items-center gap-6 rounded-xl bg-[#F3F4F6] p-3 [print-color-adjust:exact] sm:p-8 print:gap-0 print:rounded-none print:bg-transparent print:p-0"
    >
      {/* Page 1: the story of the month. */}
      <Sheet page={1} runningTitle={runningTitle} footer={`Prepared by Right Left Agency · ${formatDate(data.generatedAt)}`}>
        <div className="flex items-center justify-between gap-4">
          <Image src="/rla-logo.svg" alt="Right Left Agency" width={132} height={26} className="h-auto w-[132px]" priority />
          <span className="text-xs font-medium text-ink-body">rightleftagency.com</span>
        </div>
        <div className="flex flex-col gap-1.5 pt-1.5">
          <span className="text-[11px] font-semibold tracking-[0.08em] text-primary uppercase">{words.eyebrow}</span>
          <h1 className="text-[30px] leading-[1.15] font-bold text-ink">{words.title}</h1>
          <span className="text-[13px] text-ink-quiet">
            {formatDate(data.range.from)} – {formatDate(data.range.to)} · compared with {words.compared} · {statusLabel}
          </span>
        </div>

        <Block>
          <h2 className="text-[15px] font-semibold text-ink">Summary</h2>
          <p className="text-[13px] leading-[1.65] text-ink-body">{summaryText(data)}</p>
        </Block>

        <div className="flex flex-col gap-4 break-inside-avoid">
          <h2 className="text-[15px] font-semibold text-ink">Key numbers</h2>
          <div className="flex flex-col gap-2">
            <h3 className="text-xs font-semibold text-ink-body">Results</h3>
            <Tiles columns={4}>
              {data.search.status === "ok" ? (
                <Tile
                  label="Clicks from Google"
                  value={formatNumber(data.search.data.totals.current.clicks)}
                  change={delta(data.search.data.totals.current.clicks, data.search.data.totals.previous.clicks, versus)}
                />
              ) : (
                <Tile label="Clicks from Google" value="—" note="Not available" />
              )}
              {data.traffic.status === "ok" ? (
                <Tile
                  label="Organic visits"
                  value={formatNumber(data.traffic.data.totals.current.organicSessions)}
                  change={delta(data.traffic.data.totals.current.organicSessions, data.traffic.data.totals.previous.organicSessions, versus)}
                />
              ) : (
                <Tile label="Organic visits" value="—" note="Not available" />
              )}
              {data.leads.status === "ok" ? (
                <>
                  <Tile
                    label="Leads"
                    value={formatNumber(data.leads.data.current.genuine)}
                    note={`${formatNumber(data.leads.data.current.organic)} from organic search`}
                  />
                  <Tile
                    label="Won revenue"
                    value={formatCurrency(data.leads.data.current.wonRevenue)}
                    note={data.leads.data.current.won > 0 ? plural(data.leads.data.current.won, "deal") + " won" : "No deals won"}
                  />
                </>
              ) : (
                <>
                  <Tile label="Leads" value="—" note="Not available" />
                  <Tile label="Won revenue" value="—" note="Not available" />
                </>
              )}
            </Tiles>
          </div>
          <div className="flex flex-col gap-2">
            <h3 className="text-xs font-semibold text-ink-body">Work</h3>
            <Tiles columns={3}>
              {data.work.status === "ok" ? (
                <>
                  <Tile
                    label="Tasks completed"
                    value={formatNumber(data.work.data.completed)}
                    change={delta(data.work.data.completed, data.work.data.previousCompleted, versus)}
                  />
                  <Tile label="Open tasks" value={formatNumber(data.work.data.open)} note={`Due by the end of ${span}, not done`} />
                </>
              ) : (
                <>
                  <Tile label="Tasks completed" value="—" note="Not available" />
                  <Tile label="Open tasks" value="—" note="Not available" />
                </>
              )}
              {data.strategy.status === "ok" && data.strategy.data.averageWork !== null ? (
                <Tile label="Strategy work done" value={String(data.strategy.data.averageWork)} suffix="%" note={`${plural(data.strategy.data.items.length, "strategy", "strategies")} on the plan`} />
              ) : (
                <Tile label="Strategy work done" value="—" note="Not available" />
              )}
            </Tiles>
          </div>
        </div>

        {highlights.length ? (
          <Block>
            <h2 className="text-[15px] font-semibold text-ink">Highlights</h2>
            <Ticks items={highlights} />
          </Block>
        ) : null}
      </Sheet>

      {/* Page 2: search and traffic. */}
      <Sheet page={2} runningTitle={runningTitle}>
        <Block>
          <Heading title="Search performance" source={`Google Search Console · compared with ${words.compared}`} />
          <Sourced section={data.search}>
            {({ totals: { current, previous }, topPages, topQueries }) => (
              <>
                <Tiles columns={4}>
                  <Tile label="Clicks" value={formatNumber(current.clicks)} change={delta(current.clicks, previous.clicks, versus)} />
                  <Tile label="Impressions" value={formatNumber(current.impressions)} change={delta(current.impressions, previous.impressions, versus)} />
                  <Tile label="Click-through rate" value={current.ctr === null ? "—" : formatPercent(current.ctr, 1)} note={previous.ctr === null ? undefined : `Was ${formatPercent(previous.ctr, 1)}`} />
                  <Tile
                    label="Average position"
                    value={current.position === null ? "—" : current.position.toFixed(1)}
                    note={previous.position === null ? undefined : `Was ${previous.position.toFixed(1)} (lower is better)`}
                  />
                </Tiles>
                <Rows
                  columns={["Top pages", "Clicks", "Impressions", "Position"]}
                  widths="minmax(0,1fr) 70px 90px 60px"
                  empty={`No pages had clicks ${span}`}
                  rows={topPages.slice(0, 5).map((row) => [pathOf(row.url), formatNumber(row.clicks), formatNumber(row.impressions), row.position?.toFixed(1) ?? "—"])}
                />
                <Rows
                  columns={["Top keywords", "Clicks", "Impressions", "Position"]}
                  widths="minmax(0,1fr) 70px 90px 60px"
                  empty={`No keywords had clicks ${span}`}
                  rows={topQueries.slice(0, 5).map((row) => [row.query, formatNumber(row.clicks), formatNumber(row.impressions), row.position?.toFixed(1) ?? "—"])}
                />
              </>
            )}
          </Sourced>
        </Block>
        <Divider />
        <Block>
          <Heading
            title="Traffic"
            source={
              data.traffic.status === "ok"
                ? `Google Analytics · ${plural(data.traffic.data.totals.current.sessions, "visit")} in total, ${formatNumber(data.traffic.data.totals.current.organicSessions)} from organic search`
                : "Google Analytics"
            }
          />
          <Sourced section={data.traffic}>
            {({ totals: { current }, channels }) => {
              const rows = channels.filter((row) => row.sessions > 0).sort((a, b) => b.sessions - a.sessions);
              const total = rows.reduce((sum, row) => sum + row.sessions, 0) || current.sessions;
              return (
                <Bars
                  caption="Visits by channel"
                  rows={rows.slice(0, 7).map((row) => ({
                    label: row.channel,
                    value: row.sessions,
                    display: `${formatNumber(row.sessions)} · ${total ? Math.round((row.sessions / total) * 100) : 0}%`,
                    strong: /organic/i.test(row.channel),
                  }))}
                />
              );
            }}
          </Sourced>
        </Block>
      </Sheet>

      {/* Page 3: enquiries, leads and revenue. */}
      <Sheet page={3} runningTitle={runningTitle}>
        <Block>
          <Heading title="Enquiries" source={`Website form submissions recorded by Google Analytics · compared with ${words.compared}`} />
          <Sourced section={data.conversions}>
            {({ current, previous, byEvent, topPages }) => (
              <>
                <Tiles columns={3}>
                  <Tile label="Form submissions" value={formatNumber(current)} change={delta(current, previous, versus)} />
                  {byEvent.slice(0, 2).map((row) => (
                    <Tile key={row.event} label={eventLabel(row.event)} value={formatNumber(row.count)} note="Times it fired" />
                  ))}
                </Tiles>
                <Rows
                  columns={["Page people arrived on", "Enquiries", "Visits", "Rate"]}
                  widths="minmax(0,1fr) 70px 70px 60px"
                  empty={`No enquiries ${span}`}
                  rows={topPages.slice(0, 5).map((row) => [
                    row.path === "/" ? "/ (home page)" : row.path,
                    formatNumber(row.keyEvents),
                    formatNumber(row.sessions),
                    row.conversionRate === null ? "—" : formatPercent(row.conversionRate, 1),
                  ])}
                />
              </>
            )}
          </Sourced>
        </Block>
        <Divider />
        <Block>
          <Heading title="Leads and revenue" source="Genuine leads from the website forms, spam removed" />
          <Sourced section={data.leads}>
            {({ current, previous, bySource }) => (
              <>
                <Tiles columns={4}>
                  <Tile label="Leads" value={formatNumber(current.genuine)} change={delta(current.genuine, previous.genuine, versus)} />
                  <Tile label="From organic search" value={formatNumber(current.organic)} change={delta(current.organic, previous.organic, versus)} />
                  <Tile label="Deals won" value={formatNumber(current.won)} change={delta(current.won, previous.won, versus)} />
                  <Tile label="Won revenue" value={formatCurrency(current.wonRevenue)} note={`Spam removed: ${formatNumber(current.spam)}`} />
                </Tiles>
                <Bars
                  caption={`Where the ${plural(current.genuine, "lead")} came from`}
                  rows={bySource
                    .filter((row) => row.count > 0)
                    .sort((a, b) => b.count - a.count)
                    .map((row) => ({ label: row.source, value: row.count, display: formatNumber(row.count), strong: /organic|ai/i.test(row.source) }))}
                />
                {bySource.every((row) => row.count === 0) ? <p className="text-xs text-ink-quiet">No leads came in {span}.</p> : null}
              </>
            )}
          </Sourced>
        </Block>
      </Sheet>

      {/* Page 4: work, strategy and what comes next. */}
      <Sheet page={4} runningTitle={runningTitle}>
        <Block>
          <Heading
            title="Work completed"
            source={data.work.status === "ok" ? `${plural(data.work.data.completed, "task")} done ${words.during} · from Teamwork` : "Teamwork"}
          />
          <Sourced section={data.work}>
            {({ completed, completedTasks }) =>
              completedTasks.length ? (
                <ul className="border-b border-line-soft">
                  {completedTasks.slice(0, 12).map((task) => (
                    <li key={task.id} className="grid min-h-6 grid-cols-[16px_minmax(0,1fr)_110px_48px] items-center gap-2 border-t border-line-soft py-0.5 text-xs">
                      <span aria-hidden className="flex size-4 items-center justify-center rounded-full bg-[#DCFCE7] text-tone-good-fg">
                        <Check className="size-2.5" strokeWidth={3} />
                      </span>
                      <span className="truncate text-ink">{task.name}</span>
                      <span className="truncate text-ink-quiet">{task.category}</span>
                      <span className="text-right text-ink-quiet">{task.completedDate ? formatDate(task.completedDate).replace(/, \d{4}$/, "") : ""}</span>
                    </li>
                  ))}
                  {completed > Math.min(12, completedTasks.length) ? (
                    <li className="border-t border-line-soft py-1 text-[11px] text-ink-quiet">
                      and {formatNumber(completed - Math.min(12, completedTasks.length))} more
                    </li>
                  ) : null}
                </ul>
              ) : (
                <p className="text-xs text-ink-quiet">No tasks were completed {span}.</p>
              )
            }
          </Sourced>
        </Block>
        <Block>
          <Heading title="Strategy progress" source="The yearly SEO plan, as recorded when this report was generated" />
          <Sourced section={data.strategy}>
            {({ items }) => (
              <Rows
                columns={["Strategy", "Goal reached", "Work done"]}
                widths="minmax(0,1fr) 90px 80px"
                empty="No strategies on the plan"
                rows={items.slice(0, 8).map((item) => [
                  item.initiative,
                  item.achieved === null ? "—" : `${item.achieved}%`,
                  item.workProgress === null ? "—" : `${item.workProgress}%`,
                ])}
              />
            )}
          </Sourced>
        </Block>
        {missed.length ? (
          <Block>
            <h2 className="text-[15px] font-semibold text-ink">What didn&rsquo;t happen</h2>
            <ul className="flex list-disc flex-col gap-1 pl-5 text-xs leading-normal text-ink-body">
              {missed.map((item, index) => (
                <li key={index}>{item}</li>
              ))}
            </ul>
          </Block>
        ) : null}
        {next.length ? (
          <Block>
            <h2 className="text-[15px] font-semibold text-ink">What comes next</h2>
            <ul className="flex flex-col gap-1">
              {next.map((item, index) => (
                <li key={index} className="grid grid-cols-[84px_minmax(0,1fr)] gap-2.5 text-xs leading-normal">
                  <span className="font-semibold text-primary">Next month</span>
                  <span className="text-ink-body">{item}</span>
                </li>
              ))}
            </ul>
          </Block>
        ) : null}
        <div className="mt-auto flex flex-col gap-[3px] rounded-lg border border-line bg-surface-subtle px-3.5 py-2.5 break-inside-avoid">
          <span className="text-[11px] font-semibold text-ink-body">How these numbers are measured</span>
          <span className="text-[11px] leading-[1.55] text-ink-quiet">
            Search: Google Search Console. Traffic and form submissions: Google Analytics. Leads and revenue: the dashboard&rsquo;s lead records, spam
            removed. Work: Teamwork. Strategy: the SEO Roadmap project in Teamwork. Every figure is compared with {words.before}.
          </span>
        </div>
      </Sheet>
    </div>
  );
}
