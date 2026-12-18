"use client";

import { useEffect, useState, type ReactNode } from "react";
import { CheckCircle2, ChevronRight, Circle, ExternalLink as ExternalLinkIcon, KanbanSquare, List, Target } from "lucide-react";
import { EmptyState } from "@/components/data/empty-state";
import { ExternalLink } from "@/components/data/external-link";
import { MetricCard, MetricGrid } from "@/components/data/metric-card";
import { Panel } from "@/components/data/panel";
import { SegmentedControl } from "@/components/data/segmented-control";
import { StatusBadge, Tag } from "@/components/data/status-badge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { allRows } from "@/lib/domain/roadmap-view";
import { goalAchievement, groupByGoal, kpiText, reviewState, summarizeStrategies } from "@/lib/domain/strategy";
import { formatDate, formatDateTime, formatMonthShort, formatNumber } from "@/lib/format";
import type { Strategy, TaggedInitiatives } from "@/lib/types";
import { cn } from "@/lib/utils";
import { RoadmapList } from "./roadmap-list";
import { barKind, Meter, needsStatusBadge, statusTone, type BarKind } from "./roadmap-parts";

function monthsRange(strategy: Strategy): string {
  if (!strategy.startDate) return "—";
  const start = formatMonthShort(strategy.startDate.slice(0, 7));
  if (!strategy.endDate) return `From ${start}`;
  const sameYear = strategy.startDate.slice(0, 4) === strategy.endDate.slice(0, 4);
  const end = formatMonthShort(strategy.endDate.slice(0, 7));
  const tail = sameYear ? "" : ` ${strategy.endDate.slice(0, 4)}`;
  return start === end && sameYear ? start : `${start} – ${end}${tail}`;
}

// ---- Shared pieces ----------------------------------------------------------

/** The strategy's initiatives, ticked when completed in Teamwork. */
function InitiativeList({ strategy, showStatus = false }: { strategy: Strategy; showStatus?: boolean }) {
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
          {showStatus && !initiative.done ? (
            <span className="ml-auto shrink-0">
              <StatusBadge tone={statusTone(initiative.status)} label={initiative.status} />
            </span>
          ) : null}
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

// ---- Strategy pieces --------------------------------------------------------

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

/** Share of the strategy’s initiatives that are completed. */
function WorkDoneBadge({ strategy, className }: { strategy: Strategy; className?: string }) {
  return (
    <LabelledPercent
      label="Task done"
      meterLabel={`${strategy.name}: task done`}
      percent={strategy.workProgress}
      good={barKind(strategy.status) === "done" || (strategy.workProgress ?? 0) >= 100}
      empty="No initiatives"
      className={className}
    />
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

function StrategyDrawer({
  strategy,
  today,
  onClose,
}: {
  strategy: Strategy | undefined;
  today: string;
  onClose: () => void;
}) {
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
                <span className="text-sm text-ink tabular-nums">{strategy.workProgress === null ? "No initiatives" : `${strategy.workProgress}% done`}</span>
                {strategy.workProgress !== null ? (
                  <Meter label={`${strategy.name}: work done`} percent={strategy.workProgress} tone={barKind(strategy.status) === "done" ? "good" : "info"} />
                ) : null}
              </div>
            </DetailSection>

            <DetailSection title={`Initiatives · ${done} of ${strategy.initiatives.length} done`}>
              <InitiativeList strategy={strategy} showStatus />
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
  return (
    <article className="flex flex-col gap-2 rounded-[10px] border border-input bg-card px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <Tag className="h-5 text-[11px]">{strategy.goal}</Tag>
        {needsStatusBadge(strategy.status) ? <StatusBadge tone={statusTone(strategy.status)} label={strategy.status} /> : null}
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
  tagged,
  today,
  projectName,
  projectUrl,
}: {
  strategies: Strategy[];
  /** What is tagged "S <strategy>" in Teamwork. */
  tagged: TaggedInitiatives[];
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
  const initiatives = allRows(strategies, tagged).map((row) => row.initiative);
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
          detail="Tasks completed in Teamwork"
        />
        <MetricCard tone="amber" label="Reviews overdue" value={formatNumber(overdue)} detail="Next review date has passed" />
      </MetricGrid>

      <Panel
        flush
        id="goals"
        title="Initiatives"
        description={
          <>
            Group them and pick columns; statuses come from Teamwork. Live from{" "}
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
        {view === "board" ? (
          <StrategyBoard strategies={strategies} onOpen={setOpenId} />
        ) : (
          <RoadmapList strategies={strategies} tagged={tagged} today={today} onOpen={setOpenId} />
        )}
      </Panel>

      <StrategyDrawer
        strategy={strategies.find((strategy) => strategy.id === openId)}
        today={today}
        onClose={() => setOpenId(null)}
      />

    </>
  );
}
