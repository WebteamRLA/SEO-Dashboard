"use client";

import { Fragment, useEffect, useState, type ReactNode } from "react";
import { CheckCircle2, ChevronRight, Circle, Columns3, Layers, Target } from "lucide-react";
import { ExternalLink } from "@/components/data/external-link";
import { StatusBadge, Tag } from "@/components/data/status-badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  DEFAULT_ROADMAP_COLUMNS,
  groupInitiatives,
  readColumns,
  readGroupBy,
  ROADMAP_COLUMNS,
  ROADMAP_GROUP_BY,
  type InitiativeRow,
  type RoadmapColumn,
  type RoadmapGroupBy,
  type RowGroup,
} from "@/lib/domain/roadmap-view";
import { goalAchievement, reviewState } from "@/lib/domain/strategy";
import { formatDate, formatNumber } from "@/lib/format";
import type { Strategy } from "@/lib/types";
import { cn } from "@/lib/utils";
import { barKind, GroupChevron, GoalProgressSummary, PercentCell, statusTone } from "./roadmap-parts";

const PREFS_KEY = "rla.roadmap.list";

type OpenStrategy = (id: string) => void;

function achievedOf(strategy: Strategy): number | null {
  return strategy.kpiTarget ? goalAchievement(strategy.kpiTarget, strategy.kpiCurrent) : null;
}

/** A date, in red with "overdue" once it has passed on something not finished. */
function DateCell({ date, today, finished }: { date: string | null; today: string; finished: boolean }) {
  if (!date) return <span className="text-ink-quiet">—</span>;
  const overdue = !finished && reviewState(date, today) === "overdue";
  return (
    <span className={cn("whitespace-nowrap tabular-nums", overdue ? "font-medium text-tone-critical-fg" : "text-ink-body")}>
      {formatDate(date)}
      {overdue ? <span className="sr-only"> (overdue)</span> : null}
    </span>
  );
}

function StrategyButton({ strategy, onOpen, className }: { strategy: Strategy; onOpen: OpenStrategy; className?: string }) {
  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        onOpen(strategy.id);
      }}
      className={cn("max-w-full truncate rounded text-left outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring", className)}
      title={`Open ${strategy.name}`}
    >
      {strategy.name}
    </button>
  );
}

function cell(column: RoadmapColumn, row: InitiativeRow, today: string, onOpen: OpenStrategy): ReactNode {
  const { initiative, strategy } = row;
  switch (column) {
    case "strategy":
      return <StrategyButton strategy={strategy} onOpen={onOpen} className="block text-ink-body" />;
    case "goal":
      return <span className="block truncate text-ink-body">{strategy.goal}</span>;
    case "goalType":
      return <Tag className="h-5 text-[11px]">{strategy.priority}</Tag>;
    case "start":
      return <DateCell date={initiative.startDate} today={today} finished />;
    case "due":
      return <DateCell date={initiative.dueDate} today={today} finished={initiative.done} />;
    case "achieved": {
      const achieved = achievedOf(strategy);
      return <PercentCell label={`${strategy.name}: goal achieved`} percent={achieved} good={(achieved ?? 0) >= 100} empty={strategy.kpiTarget ? "Not recorded" : "No KPI"} />;
    }
    case "workDone":
      return (
        <PercentCell
          label={`${strategy.name}: task done`}
          percent={strategy.workProgress}
          good={barKind(strategy.status) === "done" || (strategy.workProgress ?? 0) >= 100}
          empty="Not reported"
        />
      );
    case "owner":
      return <span className="block truncate text-ink-body">{strategy.owner ?? "—"}</span>;
    case "nextReview":
      return <DateCell date={strategy.nextReview} today={today} finished={barKind(strategy.status) === "done"} />;
  }
}

const COLUMN_CLASS: Record<RoadmapColumn, string> = {
  strategy: "w-[200px] max-w-[200px]",
  goal: "w-[170px] max-w-[170px]",
  goalType: "w-[110px]",
  start: "w-[120px]",
  due: "w-[120px]",
  achieved: "w-[130px]",
  workDone: "w-[130px]",
  owner: "w-[150px] max-w-[150px]",
  nextReview: "w-[120px]",
};

const COLUMN_HINT: Partial<Record<RoadmapColumn, string>> = {
  achieved: "How much of its strategy's KPI target is reached",
  workDone: "Its strategy's progress in Teamwork",
  owner: "Its strategy's owner",
  nextReview: "Its strategy's next review",
};

function GroupHeader({
  group,
  groupBy,
  open,
  onToggle,
  onOpen,
}: {
  group: RowGroup;
  groupBy: RoadmapGroupBy;
  open: boolean;
  onToggle: () => void;
  onOpen: OpenStrategy;
}) {
  const count = `${formatNumber(group.rows.length)} ${group.rows.length === 1 ? "initiative" : "initiatives"}`;
  const toggle = (
    <button
      type="button"
      aria-expanded={open}
      onClick={(event) => {
        event.stopPropagation();
        onToggle();
      }}
      className="flex min-w-0 items-center gap-2 rounded text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <GroupChevron open={open} />
      {groupBy === "status" ? (
        <StatusBadge tone={statusTone(group.label)} label={group.label} />
      ) : groupBy === "goal" ? (
        <>
          <Target className="size-4 shrink-0 text-tone-info-fg" aria-hidden />
          <span className="truncate text-sm font-semibold text-ink">{group.label}</span>
        </>
      ) : (
        <span className="sr-only">{open ? "Hide" : "Show"} initiatives of</span>
      )}
    </button>
  );

  let body: ReactNode;
  if (groupBy === "strategy" && group.strategy) {
    const strategy = group.strategy;
    const achieved = achievedOf(strategy);
    body = (
      <>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {toggle}
          <StrategyButton strategy={strategy} onOpen={onOpen} className="text-sm font-semibold text-ink" />
          <Tag className="h-5 text-[11px]">{strategy.goal}</Tag>
          <StatusBadge tone={statusTone(strategy.status)} label={strategy.status} />
          <span className="text-xs font-normal text-ink-quiet">{count}</span>
        </div>
        <div className="flex items-center gap-5">
          <div className="flex flex-col gap-0.5">
            <span className="text-[11px] font-medium text-ink-quiet">Goal achieved</span>
            <PercentCell label={`${strategy.name}: goal achieved`} percent={achieved} good={(achieved ?? 0) >= 100} empty={strategy.kpiTarget ? "Not recorded" : "No KPI"} />
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-[11px] font-medium text-ink-quiet">Task done</span>
            <PercentCell
              label={`${strategy.name}: task done`}
              percent={strategy.workProgress}
              good={barKind(strategy.status) === "done" || (strategy.workProgress ?? 0) >= 100}
              empty="Not reported"
            />
          </div>
          <Button variant="ghost" size="sm" className="text-ink-body" onClick={() => onOpen(strategy.id)}>
            Details
            <span className="sr-only"> of {strategy.name}</span>
            <ChevronRight className="size-3.5" aria-hidden />
          </Button>
        </div>
      </>
    );
  } else if (groupBy === "goal" && group.goal) {
    const goal = group.goal;
    body = (
      <>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {toggle}
          <span className="text-xs font-normal text-ink-quiet">
            {formatNumber(goal.strategies.length)} {goal.strategies.length === 1 ? "strategy" : "strategies"} · {count}
          </span>
        </div>
        <GoalProgressSummary group={goal} compact />
      </>
    );
  } else {
    body = (
      <div className="flex items-center gap-2">
        {toggle}
        <span className="text-xs font-normal text-ink-quiet">{count}</span>
      </div>
    );
  }

  return (
    <div onClick={onToggle} className="flex cursor-pointer flex-wrap items-center justify-between gap-x-6 gap-y-2">
      {body}
    </div>
  );
}

function Toolbar({
  groupBy,
  columns,
  total,
  onGroupBy,
  onColumns,
}: {
  groupBy: RoadmapGroupBy;
  columns: RoadmapColumn[];
  total: number;
  onGroupBy: (value: RoadmapGroupBy) => void;
  onColumns: (value: RoadmapColumn[]) => void;
}) {
  const groupLabel = ROADMAP_GROUP_BY.find((option) => option.value === groupBy)?.label ?? "None";
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3">
      <span className="text-sm text-ink-quiet">
        {formatNumber(total)} {total === 1 ? "initiative" : "initiatives"}
      </span>
      <div className="flex items-center gap-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm">
              <Layers aria-hidden />
              Group: {groupLabel}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuLabel className="text-xs text-ink-quiet">Group initiatives by</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={groupBy} onValueChange={(value) => onGroupBy(value as RoadmapGroupBy)}>
              {ROADMAP_GROUP_BY.map((option) => (
                <DropdownMenuRadioItem key={option.value} value={option.value}>
                  {option.label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm">
              <Columns3 aria-hidden />
              Columns
              <span className="text-ink-quiet tabular-nums">{columns.length}</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuLabel className="text-xs text-ink-quiet">Show columns</DropdownMenuLabel>
            {ROADMAP_COLUMNS.map((column) => (
              <DropdownMenuCheckboxItem
                key={column.value}
                checked={columns.includes(column.value)}
                onSelect={(event) => event.preventDefault()}
                onCheckedChange={(checked) =>
                  onColumns(readColumns(checked ? [...columns, column.value] : columns.filter((value) => value !== column.value)))
                }
              >
                {column.label}
              </DropdownMenuCheckboxItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => onColumns([...DEFAULT_ROADMAP_COLUMNS])}>Reset columns</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}

/**
 * The roadmap as a list of initiatives, like a ClickUp list: group them by
 * status, goal or strategy and pick the columns. Statuses are read from Teamwork.
 * The grouping and columns are remembered on this browser.
 */
export function RoadmapList({
  strategies,
  today,
  onOpen,
}: {
  strategies: Strategy[];
  today: string;
  onOpen: OpenStrategy;
}) {
  const [groupBy, setGroupBy] = useState<RoadmapGroupBy>("status");
  const [columns, setColumns] = useState<RoadmapColumn[]>([...DEFAULT_ROADMAP_COLUMNS]);
  // Groups the viewer has opened or closed. Under None the status groups start open;
  // goals and strategies start closed, so those read as an overview until one is opened.
  const [toggled, setToggled] = useState<ReadonlySet<string>>(() => new Set());

  // Read the saved view once after hydration, so the server and first client render match.
  useEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(PREFS_KEY) ?? "null") as { groupBy?: unknown; columns?: unknown } | null;
      if (!saved) return;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- restoring the saved view after hydration
      setGroupBy(readGroupBy(saved.groupBy));
      setColumns(readColumns(saved.columns));
    } catch {
      // No storage, or a broken entry: keep the defaults.
    }
  }, []);

  function save(next: { groupBy: RoadmapGroupBy; columns: RoadmapColumn[] }) {
    try {
      window.localStorage.setItem(PREFS_KEY, JSON.stringify(next));
    } catch {
      // No storage: the choice lasts until the page is left.
    }
  }

  const changeGroupBy = (value: RoadmapGroupBy) => {
    setGroupBy(value);
    setToggled(new Set());
    save({ groupBy: value, columns });
  };
  const changeColumns = (value: RoadmapColumn[]) => {
    setColumns(value);
    save({ groupBy, columns: value });
  };
  const toggle = (key: string) =>
    setToggled((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const sections = groupInitiatives(strategies, groupBy);
  const total = strategies.reduce((sum, strategy) => sum + strategy.initiatives.length, 0);
  const span = columns.length + 2;

  return (
    <div>
      <Toolbar groupBy={groupBy} columns={columns} total={total} onGroupBy={changeGroupBy} onColumns={changeColumns} />
      <div role="region" aria-label="Initiatives, scroll sideways on small screens" tabIndex={0} className="scroll-thin overflow-x-auto outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
        <table className="w-full min-w-[720px] border-collapse text-[13px]">
          <thead>
            <tr className="border-b border-border bg-[#F9FAFB] text-left text-xs font-medium text-ink-quiet dark:bg-muted/40">
              <th scope="col" className="min-w-[260px] px-5 py-2 font-medium">
                Initiative
              </th>
              <th scope="col" className="w-[150px] px-3 py-2 font-medium">
                Status
              </th>
              {columns.map((column) => (
                <th key={column} scope="col" title={COLUMN_HINT[column]} className={cn("px-3 py-2 font-medium whitespace-nowrap", COLUMN_CLASS[column])}>
                  {ROADMAP_COLUMNS.find((option) => option.value === column)?.label}
                </th>
              ))}
            </tr>
          </thead>
          {sections.map((section) => (
            <Fragment key={section.key}>
              {section.label ? (
                <tbody>
                  <tr>
                    <th
                      scope="colgroup"
                      colSpan={span}
                      className="border-b border-border bg-tone-info-bg/30 px-5 pt-4 pb-2 text-left text-xs font-bold tracking-[0.06em] text-tone-info-fg uppercase"
                    >
                      {section.label}
                    </th>
                  </tr>
                </tbody>
              ) : null}
              {section.groups.map((group) => {
                const open = (groupBy === "status") !== toggled.has(group.key);
                return (
                  <tbody key={group.key} aria-label={group.label}>
                    <tr className="border-b border-line-soft bg-[#FBFBFC] transition-colors hover:bg-tone-info-bg/30 dark:bg-muted/20">
                      <th scope="rowgroup" colSpan={span} className="px-5 py-2.5 text-left font-normal">
                        <GroupHeader group={group} groupBy={groupBy} open={open} onToggle={() => toggle(group.key)} onOpen={onOpen} />
                      </th>
                    </tr>
                    {open && group.rows.length === 0 ? (
                      <tr className="border-b border-line-soft">
                        <td colSpan={span} className="py-3 pl-12 text-xs text-ink-quiet">
                          No initiatives yet
                        </td>
                      </tr>
                    ) : null}
                    {open
                      ? group.rows.map((row) => (
                          <tr key={`${row.strategy.id}:${row.initiative.id}`} className="border-b border-line-soft transition-colors hover:bg-[#1118270a]">
                            <td className="py-2.5 pr-3 pl-12">
                              <div className="flex items-start gap-2">
                                {row.initiative.done ? (
                                  <CheckCircle2 className="mt-px size-4 shrink-0 text-status-good" aria-label="Done" />
                                ) : (
                                  <Circle className="mt-px size-4 shrink-0 text-ink-quiet" aria-label="Open" />
                                )}
                                <ExternalLink
                                  href={row.initiative.url ?? undefined}
                                  className={cn("min-w-0 font-medium", row.initiative.done ? "text-ink-quiet line-through" : "text-ink")}
                                >
                                  {row.initiative.name}
                                </ExternalLink>
                              </div>
                            </td>
                            <td className="w-[150px] px-3 py-2.5 align-middle">
                              <StatusBadge tone={statusTone(row.initiative.status)} label={row.initiative.status} />
                            </td>
                            {columns.map((column) => (
                              <td key={column} className={cn("px-3 py-2.5 align-middle", COLUMN_CLASS[column])}>
                                {cell(column, row, today, onOpen)}
                              </td>
                            ))}
                          </tr>
                        ))
                      : null}
                  </tbody>
                );
              })}
            </Fragment>
          ))}
        </table>
      </div>
    </div>
  );
}
