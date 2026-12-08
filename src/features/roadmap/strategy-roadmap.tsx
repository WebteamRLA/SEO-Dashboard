"use client";

import { useEffect, useState, type ReactNode } from "react";
import { CheckCircle2, ChevronDown, ChevronRight, Circle, ExternalLink as ExternalLinkIcon, KanbanSquare, List, Target } from "lucide-react";
import { EmptyState } from "@/components/data/empty-state";
import { ExternalLink } from "@/components/data/external-link";
import { MetricCard, MetricGrid } from "@/components/data/metric-card";
import { Panel, Legend, LegendItem } from "@/components/data/panel";
import { SegmentedControl } from "@/components/data/segmented-control";
import { StatusBadge, Tag } from "@/components/data/status-badge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { goalAchievement, groupByGoal, kpiText, reviewState, summarizeStrategies, type GoalGroup } from "@/lib/domain/strategy";
import { formatDate, formatDateTime, formatMonthShort, formatNumber } from "@/lib/format";
import type { StatusTone, Strategy } from "@/lib/types";
import { cn } from "@/lib/utils";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const GREEN = "#16A34A";
const BLUE = "#0091FF";
const GREY = "#D1D5DB";
const AMBER = "#F59E0B";

function statusTone(status: string): StatusTone {
  const value = status.trim().toLowerCase();
  if (value === "completed" || value === "done") return "good";
  if (value === "in progress") return "info";
  if (value === "blocked" || value === "at risk") return "critical";
  return "neutral";
}

type BarKind = "done" | "active" | "planned" | "other";

/** Same classification as summarizeStrategies, so bars, columns and tiles agree. */
function barKind(status: string): BarKind {
  const value = status.trim().toLowerCase();
  if (value === "completed" || value === "done") return "done";
  if (value === "in progress") return "active";
  if (value === "planned") return "planned";
  return "other";
}

/** A labelled meter; the bar caps at 100% while the label shows the real figure. */
function Meter({ label, percent, tone = "info" }: { label: string; percent: number; tone?: "info" | "good" }) {
  const width = Math.min(100, Math.max(0, percent));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={width}
      className="h-1.5 w-full overflow-hidden rounded-[3px] bg-line"
    >
      <div className={cn("h-full rounded-[3px]", tone === "good" ? "bg-status-good" : "bg-bar")} style={{ width: `${width}%` }} />
    </div>
  );
}

function monthsRange(strategy: Strategy): string {
  if (!strategy.startDate) return "—";
  const start = formatMonthShort(strategy.startDate.slice(0, 7));
  if (!strategy.endDate) return `From ${start}`;
  const sameYear = strategy.startDate.slice(0, 4) === strategy.endDate.slice(0, 4);
  const end = formatMonthShort(strategy.endDate.slice(0, 7));
  const tail = sameYear ? "" : ` ${strategy.endDate.slice(0, 4)}`;
  return start === end && sameYear ? start : `${start} – ${end}${tail}`;
}

// ---- Timeline -------------------------------------------------------------

/** Position of a date within a year as 0..1; dates outside the year clamp to 0 or 1. */
function yearFraction(date: string, year: number): number {
  const start = Date.UTC(year, 0, 1);
  const end = Date.UTC(year + 1, 0, 1);
  const time = Date.parse(`${date}T00:00:00Z`);
  return Math.min(1, Math.max(0, (time - start) / (end - start)));
}

function Timeline({ strategies, today }: { strategies: Strategy[]; today: string }) {
  const year = Number(today.slice(0, 4));
  const rows = [...strategies].sort((a, b) => a.sortOrder - b.sortOrder);
  const currentMonth = Number(today.slice(5, 7)) - 1;
  const todayPct = yearFraction(today, year) * 100;

  return (
    <Panel
      id="timeline"
      title={`${year} strategy timeline`}
      description="Each bar runs from a strategy's start to due date in Teamwork; the filled part shows work done"
      actions={
        <Legend>
          <LegendItem color={GREEN} label="Done" />
          <LegendItem color={BLUE} label="In progress" />
          <LegendItem color={GREY} label="Planned" />
          {rows.some((strategy) => barKind(strategy.status) === "other") ? <LegendItem color={AMBER} label="Other status" /> : null}
        </Legend>
      }
    >
      <div className="overflow-x-auto">
        <div className="min-w-[720px] pb-9">
          <div className="flex h-7 items-center">
            <span className="w-[220px] flex-none" />
            <div className="flex flex-1">
              {MONTHS.map((month, index) => (
                <span
                  key={month}
                  className={cn("min-w-0 flex-1 text-center text-xs font-medium", index === currentMonth ? "text-primary" : "text-ink-quiet")}
                >
                  {month}
                </span>
              ))}
            </div>
          </div>
          <div className="flex">
            <div className="flex w-[220px] flex-none flex-col">
              {rows.map((strategy) => (
                <div key={strategy.id} className="flex h-12 flex-col justify-center border-t border-line-soft pr-3 leading-[1.3]">
                  <span className="truncate text-[13px] font-semibold text-ink" title={strategy.name}>
                    {strategy.name}
                  </span>
                  <span className="truncate text-xs text-ink-quiet" title={strategy.goal}>
                    {strategy.goal}
                  </span>
                </div>
              ))}
            </div>
            <div className="relative min-w-0 flex-1">
              <div aria-hidden className="absolute inset-0 flex">
                {MONTHS.map((month, index) => (
                  <div key={month} className={cn("flex-1 border-l", index === 0 ? "border-transparent" : "border-line-soft")} />
                ))}
              </div>
              <div className="relative flex flex-col">
                {rows.map((strategy) => {
                  const hasBar = strategy.startDate && strategy.endDate && strategy.endDate >= strategy.startDate;
                  const kind = barKind(strategy.status);
                  const left = hasBar ? yearFraction(strategy.startDate!, year) * 100 : 0;
                  const right = hasBar ? yearFraction(strategy.endDate!, year) * 100 : 0;
                  const visible = hasBar && right > left;
                  const progress = kind === "done" ? 100 : Math.min(100, Math.max(0, strategy.workProgress ?? 0));
                  const label = `${strategy.name}: ${strategy.status}${
                    strategy.workProgress === null ? "" : `, ${strategy.workProgress}% work done`
                  }${hasBar ? `, ${formatDate(strategy.startDate)} to ${formatDate(strategy.endDate)}` : ", no start and due date in Teamwork"}`;
                  return (
                    <div key={strategy.id} className="relative h-12 border-t border-line-soft">
                      {visible ? (
                        <div
                          role="img"
                          aria-label={label}
                          className="absolute top-[14px] h-5 overflow-hidden rounded-[5px]"
                          style={{
                            left: `${left}%`,
                            width: `${right - left}%`,
                            background: kind === "planned" ? GREY : kind === "done" ? GREEN : kind === "other" ? AMBER : "var(--bar-light)",
                          }}
                        >
                          {kind === "active" ? <div className="h-full bg-bar" style={{ width: `${progress}%` }} /> : null}
                        </div>
                      ) : (
                        <span className="sr-only">{label}</span>
                      )}
                    </div>
                  );
                })}
              </div>
              <div aria-hidden className="absolute -top-0 bottom-0 w-px bg-ink" style={{ left: `${todayPct}%` }}>
                <span className="absolute -bottom-6 left-1/2 h-[18px] -translate-x-1/2 rounded bg-ink px-1.5 text-[11px] leading-[18px] font-semibold whitespace-nowrap text-white">
                  Today
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Panel>
  );
}

// ---- Shared pieces ----------------------------------------------------------

/** The strategy's subtasks in Teamwork, ticked when completed. */
function InitiativeList({ strategy }: { strategy: Strategy }) {
  if (strategy.initiatives.length === 0) return <p className="text-xs text-ink-quiet">No initiatives yet</p>;
  return (
    <ul className="flex flex-col gap-1" aria-label={`Initiatives of ${strategy.name}`}>
      {strategy.initiatives.map((initiative) => (
        <li key={initiative.id} className="flex items-start gap-1.5 text-[13px] leading-[1.35]">
          {initiative.done ? (
            <CheckCircle2 className="mt-px size-3.5 shrink-0 text-status-good" aria-label="Done" />
          ) : (
            <Circle className="mt-px size-3.5 shrink-0 text-ink-quiet" aria-label="Open" />
          )}
          <ExternalLink href={initiative.url ?? undefined} className={cn("min-w-0", initiative.done ? "text-ink-quiet line-through" : "text-ink-body")}>
            {initiative.name}
          </ExternalLink>
        </li>
      ))}
    </ul>
  );
}

/** "4 of 15 leads/month" with a meter and "27% achieved". */
function KpiCell({ strategy }: { strategy: Strategy }) {
  if (!strategy.kpiTarget) return <span className="text-[13px] text-ink-quiet">No KPI set</span>;
  const achieved = goalAchievement(strategy.kpiTarget, strategy.kpiCurrent);
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-[13px] text-ink-body">
        <span className="font-medium">{kpiText(strategy.kpiCurrent, strategy.kpiUnit)}</span>
        <span className="text-ink-quiet"> of {kpiText(strategy.kpiTarget, strategy.kpiUnit)}</span>
      </p>
      {achieved === null ? (
        <p className="text-xs text-ink-quiet">Nothing recorded yet</p>
      ) : (
        <>
          <Meter label={`${strategy.name}: KPI achieved`} percent={achieved} tone={achieved >= 100 ? "good" : "info"} />
          <p className={cn("text-xs tabular-nums", achieved >= 100 ? "font-medium text-tone-good-fg" : "text-ink-quiet")}>
            {formatNumber(achieved)}% achieved
          </p>
        </>
      )}
    </div>
  );
}

/** The goal's own progress: its strategies' KPIs in one unit, added up. */
function GoalProgressSummary({ group, compact = false }: { group: GoalGroup; compact?: boolean }) {
  const { progress } = group;
  if (progress.target === null) return <span className="text-xs text-ink-quiet">No KPI set on its strategies</span>;
  const achieved = progress.achieved;
  return (
    <div className={cn("flex flex-col gap-1", compact ? "" : "min-w-[220px]")}>
      <p className="text-[13px] text-ink-body">
        <span className="font-semibold text-ink">{kpiText(progress.currentText, progress.unit)}</span>
        <span className="text-ink-quiet"> of {kpiText(progress.targetText, progress.unit)}</span>
        {achieved !== null ? (
          <span className={cn("ml-1.5 text-xs font-semibold tabular-nums", achieved >= 100 ? "text-tone-good-fg" : "text-tone-info-fg")}>
            {formatNumber(achieved)}% achieved
          </span>
        ) : null}
      </p>
      {achieved !== null ? <Meter label={`${group.goal}: goal achieved`} percent={achieved} tone={achieved >= 100 ? "good" : "info"} /> : null}
      <p className="text-[11px] text-ink-quiet">
        {achieved === null ? "Nothing recorded yet · " : ""}
        {progress.counted > 1 ? `${progress.counted} strategies added up` : "From 1 strategy"}
        {progress.otherUnits.length > 0 ? ` · not added: ${progress.otherUnits.join(", ")}` : ""}
      </p>
    </div>
  );
}

// ---- List: goal › strategy › initiatives -------------------------------------

type OpenStrategy = (id: string) => void;

function DetailsButton({ strategy, onOpen }: { strategy: Strategy; onOpen: OpenStrategy }) {
  return (
    <Button variant="ghost" size="sm" className="shrink-0 text-ink-body" onClick={() => onOpen(strategy.id)}>
      Details
      <span className="sr-only"> of {strategy.name}</span>
      <ChevronRight className="size-3.5" aria-hidden />
    </Button>
  );
}

/** A small label over a percentage and its meter: "Goal achieved 27%", "Task done 30%". */
function LabelledPercent({
  label,
  meterLabel,
  percent,
  good,
  empty,
  className,
}: {
  label: string;
  meterLabel: string;
  percent: number | null;
  good: boolean;
  empty: string;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <span className="text-[11px] font-medium text-ink-quiet">{label}</span>
      {percent === null ? (
        <span className="text-xs text-ink-quiet">{empty}</span>
      ) : (
        <>
          <span className={cn("text-[13px] leading-none font-semibold tabular-nums", good ? "text-tone-good-fg" : "text-tone-info-fg")}>
            {formatNumber(percent)}%
          </span>
          <Meter label={meterLabel} percent={percent} tone={good ? "good" : "info"} />
        </>
      )}
    </div>
  );
}

/** How much of the strategy's KPI target is reached. */
function AchievedBadge({ strategy, className }: { strategy: Strategy; className?: string }) {
  const achieved = strategy.kpiTarget ? goalAchievement(strategy.kpiTarget, strategy.kpiCurrent) : null;
  return (
    <LabelledPercent
      label="Goal achieved"
      meterLabel={`${strategy.name}: goal achieved`}
      percent={achieved}
      good={(achieved ?? 0) >= 100}
      empty={strategy.kpiTarget ? "Nothing recorded yet" : "No KPI set"}
      className={className}
    />
  );
}

/** The strategy's progress in Teamwork. */
function WorkDoneBadge({ strategy, className }: { strategy: Strategy; className?: string }) {
  return (
    <LabelledPercent
      label="Task done"
      meterLabel={`${strategy.name}: task done`}
      percent={strategy.workProgress}
      good={barKind(strategy.status) === "done" || (strategy.workProgress ?? 0) >= 100}
      empty="Not reported"
      className={className}
    />
  );
}

/** A strategy as its name, initiatives, KPI achieved and work done; everything else is in the side panel. */
function StrategyRow({ strategy, onOpen }: { strategy: Strategy; onOpen: OpenStrategy }) {
  return (
    <li className="flex items-start gap-4 border-t border-line-soft py-3 pr-4 pl-8">
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <button
          type="button"
          onClick={() => onOpen(strategy.id)}
          className="w-fit rounded text-left text-sm font-semibold text-ink outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
        >
          {strategy.name}
        </button>
        <InitiativeList strategy={strategy} />
      </div>
      <AchievedBadge strategy={strategy} className="w-36 shrink-0 pt-0.5" />
      <WorkDoneBadge strategy={strategy} className="w-28 shrink-0 pt-0.5" />
      <DetailsButton strategy={strategy} onOpen={onOpen} />
    </li>
  );
}

function GoalList({ goals, onOpen }: { goals: GoalGroup[]; onOpen: OpenStrategy }) {
  // Goals start closed, so the list reads as a goal overview; a click opens one.
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const toggle = (goal: string) =>
    setOpen((current) => {
      const next = new Set(current);
      if (next.has(goal)) next.delete(goal);
      else next.add(goal);
      return next;
    });

  return (
    <div className="flex flex-col">
      {goals.map((group, index) => {
        const expanded = open.has(group.goal);
        const listId = `goal-strategies-${index}`;
        return (
          <section key={group.goal} aria-label={group.goal} className="border-t-2 border-line first:border-t-0">
            <header
              onClick={() => toggle(group.goal)}
              className="flex cursor-pointer flex-wrap items-start justify-between gap-x-6 gap-y-2 bg-tone-info-bg/30 px-5 py-3 transition-colors duration-200 hover:bg-tone-info-bg/50"
            >
              <div className="flex min-w-0 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-[15px] font-semibold text-ink">
                    <button
                      type="button"
                      aria-expanded={expanded}
                      aria-controls={listId}
                      onClick={(event) => {
                        event.stopPropagation();
                        toggle(group.goal);
                      }}
                      className="flex items-center gap-2 rounded text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <ChevronDown
                        className={cn(
                          "size-4 shrink-0 text-ink-quiet transition-transform duration-300 ease-out motion-reduce:transition-none",
                          expanded ? "" : "-rotate-90",
                        )}
                        aria-hidden
                      />
                      <Target className="size-4 shrink-0 text-tone-info-fg" aria-hidden />
                      {group.goal}
                    </button>
                  </h3>
                  <Tag className="h-5 text-[11px]">{group.priority} goal</Tag>
                </div>
                <span className="pl-12 text-xs text-ink-quiet">
                  {group.strategies.length} {group.strategies.length === 1 ? "strategy" : "strategies"} · {group.initiatives.done} of{" "}
                  {group.initiatives.total} {group.initiatives.total === 1 ? "initiative" : "initiatives"} done
                </span>
              </div>
              <GoalProgressSummary group={group} />
            </header>
            {/* Animates height by moving the grid row between 0fr and 1fr; inert keeps closed rows out of tab order. */}
            <div
              id={listId}
              inert={!expanded}
              className={cn(
                "grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none",
                expanded ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
              )}
            >
              <ul className="min-h-0 overflow-hidden">
                {group.strategies.map((strategy) => (
                  <StrategyRow key={strategy.id} strategy={strategy} onOpen={onOpen} />
                ))}
              </ul>
            </div>
          </section>
        );
      })}
    </div>
  );
}

// ---- Side panel: one strategy's details -------------------------------------

function DetailSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 border-t border-border px-6 py-5">
      <h3 className="text-xs font-semibold tracking-wide text-ink-quiet uppercase">{title}</h3>
      {children}
    </section>
  );
}

function Fields({ items }: { items: readonly { label: string; value: ReactNode }[] }) {
  return (
    <dl className="grid gap-x-5 gap-y-3.5 sm:grid-cols-2">
      {items.map((item) => (
        <div key={item.label} className="flex min-w-0 flex-col gap-0.5">
          <dt className="text-xs text-ink-quiet">{item.label}</dt>
          <dd className="text-sm [overflow-wrap:anywhere] text-ink">{item.value || "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

function StrategyDrawer({ strategy, today, onClose }: { strategy: Strategy | undefined; today: string; onClose: () => void }) {
  const review = strategy ? reviewState(strategy.nextReview, today) : null;
  const done = strategy ? strategy.initiatives.filter((initiative) => initiative.done).length : 0;
  return (
    <Sheet open={Boolean(strategy)} onOpenChange={(open) => (open ? null : onClose())}>
      <SheetContent
        side="right"
        overlayClassName="bg-black/15 supports-backdrop-filter:backdrop-blur-none"
        className="gap-0 overflow-y-auto p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-[520px]"
      >
        {strategy ? (
          <>
            <header className="flex flex-col gap-3 px-6 pt-6 pr-14 pb-5">
              <div className="flex min-w-0 flex-col gap-1">
                <SheetTitle className="text-xl leading-tight font-semibold text-ink [overflow-wrap:anywhere]">{strategy.name}</SheetTitle>
                <SheetDescription className="text-sm text-ink-quiet">
                  {strategy.goal} · {strategy.priority} goal
                </SheetDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge tone={statusTone(strategy.status)} label={strategy.status} />
                {strategy.taskUrl ? (
                  <Button variant="outline" size="sm" asChild>
                    <a href={strategy.taskUrl} target="_blank" rel="noopener noreferrer">
                      <ExternalLinkIcon aria-hidden />
                      Open in Teamwork
                      <span className="sr-only"> (new tab)</span>
                    </a>
                  </Button>
                ) : null}
              </div>
            </header>

            <DetailSection title="KPI">
              <KpiCell strategy={strategy} />
            </DetailSection>

            <DetailSection title="Work done">
              <div className="flex flex-col gap-1.5">
                <span className="text-sm text-ink tabular-nums">{strategy.workProgress === null ? "Not reported" : `${strategy.workProgress}% done`}</span>
                {strategy.workProgress !== null ? (
                  <Meter label={`${strategy.name}: work done`} percent={strategy.workProgress} tone={barKind(strategy.status) === "done" ? "good" : "info"} />
                ) : null}
              </div>
            </DetailSection>

            <DetailSection title={`Initiatives · ${done} of ${strategy.initiatives.length} done`}>
              <InitiativeList strategy={strategy} />
            </DetailSection>

            <DetailSection title="Plan">
              <Fields
                items={[
                  { label: "Owner", value: strategy.owner },
                  { label: "Months", value: strategy.startDate ? monthsRange(strategy) : null },
                  { label: "Start", value: strategy.startDate ? formatDate(strategy.startDate) : null },
                  { label: "Due", value: strategy.endDate ? formatDate(strategy.endDate) : null },
                  { label: "Duration", value: strategy.duration },
                  {
                    label: "Next review",
                    value: strategy.nextReview ? (
                      <span className={review === "overdue" ? "font-medium text-tone-critical-fg" : undefined}>
                        {formatDate(strategy.nextReview)}
                        {review === "overdue" ? " (overdue)" : ""}
                      </span>
                    ) : null,
                  },
                ]}
              />
              {strategy.updatedAt ? <p className="text-xs text-ink-quiet">Last changed in Teamwork {formatDateTime(strategy.updatedAt)}</p> : null}
            </DetailSection>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

// ---- Board: strategies by status --------------------------------------------

const COLUMNS: { kind: BarKind; name: string; tone: { row: string; label: string; count: string } }[] = [
  {
    kind: "planned",
    name: "Planned",
    tone: { row: "bg-tone-neutral-bg/60", label: "text-tone-neutral-fg", count: "bg-tone-neutral-bg text-tone-neutral-fg ring-1 ring-[#d1d5db]" },
  },
  {
    kind: "active",
    name: "In progress",
    tone: { row: "bg-tone-info-bg/60", label: "text-tone-info-fg", count: "bg-tone-info-bg text-tone-info-fg ring-1 ring-[#b3dbff]" },
  },
  {
    kind: "done",
    name: "Done",
    tone: { row: "bg-tone-good-bg/60", label: "text-tone-good-fg", count: "bg-tone-good-bg text-tone-good-fg ring-1 ring-[#86efac]" },
  },
  {
    kind: "other",
    name: "Other status",
    tone: { row: "bg-tone-warning-bg/60", label: "text-tone-warning-fg", count: "bg-tone-warning-bg text-tone-warning-fg ring-1 ring-[#fcd34d]" },
  },
];

function StrategyCard({ strategy, onOpen }: { strategy: Strategy; onOpen: OpenStrategy }) {
  const kind = barKind(strategy.status);
  return (
    <article className="flex flex-col gap-2 rounded-[10px] border border-input bg-card px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <Tag className="h-5 text-[11px]">{strategy.goal}</Tag>
        {kind === "other" ? <StatusBadge tone={statusTone(strategy.status)} label={strategy.status} /> : null}
      </div>
      <button
        type="button"
        onClick={() => onOpen(strategy.id)}
        className="w-fit rounded text-left text-[13px] leading-[1.35] font-semibold text-ink outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
      >
        {strategy.name}
      </button>
      <InitiativeList strategy={strategy} />
      <div className="grid grid-cols-2 gap-3">
        <AchievedBadge strategy={strategy} />
        <WorkDoneBadge strategy={strategy} />
      </div>
      <div className="flex justify-end border-t border-line-soft pt-1.5">
        <DetailsButton strategy={strategy} onOpen={onOpen} />
      </div>
    </article>
  );
}

/** The strategies as columns by status, in Teamwork's order within each. "Other status" shows only when a strategy has one. */
function StrategyBoard({ strategies, onOpen }: { strategies: Strategy[]; onOpen: OpenStrategy }) {
  const sorted = [...strategies].sort((a, b) => a.sortOrder - b.sortOrder);
  const columns = COLUMNS.map((column) => ({ ...column, items: sorted.filter((strategy) => barKind(strategy.status) === column.kind) })).filter(
    (column) => column.kind !== "other" || column.items.length > 0,
  );
  return (
    <div
      role="region"
      aria-label="Strategy board, scroll sideways on small screens"
      tabIndex={0}
      className="scroll-thin overflow-x-auto px-5 pt-4 pb-5 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
    >
      <div className={cn("grid items-start gap-4", columns.length === 4 ? "min-w-[1000px] grid-cols-4" : "min-w-[760px] grid-cols-3")}>
        {columns.map((column) => {
          const headingId = `strategy-column-${column.kind}`;
          return (
            <section
              key={column.kind}
              aria-labelledby={headingId}
              className="flex min-h-40 flex-col gap-2 rounded-xl border border-border bg-[#F9FAFB] p-2.5 dark:bg-muted/40"
            >
              <header className={cn("flex items-center gap-2 rounded-lg px-2.5 py-1.5", column.tone.row)}>
                <h3 id={headingId} className={cn("text-xs font-bold tracking-[0.06em] uppercase", column.tone.label)}>
                  {column.name}
                </h3>
                <span
                  className={cn(
                    "ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold tabular-nums",
                    column.tone.count,
                  )}
                >
                  {column.items.length}
                  <span className="sr-only"> {column.items.length === 1 ? "strategy" : "strategies"}</span>
                </span>
              </header>
              <ul className="flex flex-col gap-2">
                {column.items.length === 0 ? (
                  <li className="px-1 py-3.5 text-center text-xs text-ink-quiet">No strategies</li>
                ) : (
                  column.items.map((strategy) => (
                    <li key={strategy.id}>
                      <StrategyCard strategy={strategy} onOpen={onOpen} />
                    </li>
                  ))
                )}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}

// ---- Page -------------------------------------------------------------------

type RoadmapView = "list" | "board";
const VIEW_KEY = "rla.roadmap.view";

export function StrategyRoadmap({
  strategies,
  today,
  projectName,
  projectUrl,
}: {
  strategies: Strategy[];
  today: string;
  /** "SEO Roadmap - RLA". */
  projectName: string;
  projectUrl: string;
}) {
  const [view, setView] = useState<RoadmapView>("list");
  const [openId, setOpenId] = useState<string | null>(null);

  // Remember the view on this browser. Storage can be blocked; the list is the fallback.
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read once after hydration, so server and client first render match
      if (window.localStorage.getItem(VIEW_KEY) === "board") setView("board");
    } catch {
      // No storage: start on the list.
    }
  }, []);

  function changeView(next: RoadmapView) {
    setView(next);
    try {
      window.localStorage.setItem(VIEW_KEY, next);
    } catch {
      // No storage: the choice lasts until the page is left.
    }
  }

  if (strategies.length === 0) {
    return (
      <EmptyState
        icon={Target}
        title="No strategies yet"
        description={`Add a task list for each goal and a task for each strategy in the "${projectName}" project in Teamwork.`}
      />
    );
  }
  const summary = summarizeStrategies(strategies);
  const goals = groupByGoal(strategies);
  const overdue = strategies.filter((strategy) => reviewState(strategy.nextReview, today) === "overdue").length;
  const initiatives = strategies.flatMap((strategy) => strategy.initiatives);
  const initiativesDone = initiatives.filter((initiative) => initiative.done).length;
  const primary = goals.filter((group) => /^primary$/i.test(group.priority)).length;

  return (
    <>
      <MetricGrid>
        <MetricCard
          tone="blue"
          label="Goals"
          value={formatNumber(goals.length)}
          detail={`${formatNumber(primary)} primary, ${formatNumber(goals.length - primary)} secondary`}
        />
        <MetricCard
          tone="green"
          label="Strategies"
          value={formatNumber(summary.completed)}
          suffix={`/${formatNumber(summary.total)} done`}
          detail={`${formatNumber(summary.inProgress)} in progress, ${formatNumber(summary.planned)} planned`}
        />
        <MetricCard
          label="Initiatives"
          value={formatNumber(initiativesDone)}
          suffix={`/${formatNumber(initiatives.length)} done`}
          footer={
            initiatives.length > 0 ? (
              <Meter label="Initiatives done" percent={(initiativesDone / initiatives.length) * 100} tone="good" />
            ) : undefined
          }
          detail="Subtasks completed in Teamwork"
        />
        <MetricCard tone="amber" label="Reviews overdue" value={formatNumber(overdue)} detail="Next review date has passed" />
      </MetricGrid>

      <Timeline strategies={strategies} today={today} />

      <Panel
        flush
        id="goals"
        title="Goals, strategies and initiatives"
        description={
          <>
            Open a strategy for its KPI, work done, owner and review date. Live from{" "}
            <ExternalLink href={projectUrl} className="font-medium">
              {projectName}
            </ExternalLink>{" "}
            in Teamwork.
          </>
        }
        actions={
          <SegmentedControl
            label="Roadmap view"
            value={view}
            onChange={changeView}
            options={[
              { value: "list", label: "List", icon: List },
              { value: "board", label: "Board", icon: KanbanSquare },
            ]}
          />
        }
      >
        {view === "board" ? <StrategyBoard strategies={strategies} onOpen={setOpenId} /> : <GoalList goals={goals} onOpen={setOpenId} />}
      </Panel>

      <StrategyDrawer strategy={strategies.find((strategy) => strategy.id === openId)} today={today} onClose={() => setOpenId(null)} />

    </>
  );
}
