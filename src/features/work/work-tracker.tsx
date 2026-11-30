"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, CalendarDays, ChevronsUpDown, KanbanSquare, List } from "lucide-react";
import { RankedBars } from "@/components/charts/ranked-bars";
import { ExternalLink } from "@/components/data/external-link";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/components/data/empty-state";
import { ALL, FilterSelect } from "@/components/data/filter-select";
import { MetricCard, MetricGrid } from "@/components/data/metric-card";
import { Panel } from "@/components/data/panel";
import { ProgressBar } from "@/components/data/progress-bar";
import { SearchInput } from "@/components/data/search-input";
import { SegmentedControl } from "@/components/data/segmented-control";
import { StatusBadge, Tag } from "@/components/data/status-badge";
import { Button } from "@/components/ui/button";
import { toProgress } from "@/lib/domain/progress";
import { formatDate, formatNumber } from "@/lib/format";
import { TASK_STATUSES, type CategoryCount, type TaskCounts } from "@/lib/types";
import { filterTasks, STATUS_META, type TaskRow } from "./filter-tasks";

const STATUS_OPTIONS = TASK_STATUSES.map((value) => ({ value, label: STATUS_META[value].label }));

const byDue = (a: TaskRow, b: TaskRow) => a.dueDate.localeCompare(b.dueDate) || a.name.localeCompare(b.name);
const byCompletedDesc = (a: TaskRow, b: TaskRow) =>
  (b.completedDate ?? "").localeCompare(a.completedDate ?? "") || byDue(a, b);

type SortValue = string | number | null;
interface SortColumn {
  id: string;
  header: string;
  value: (row: TaskRow) => SortValue;
  hide?: string;
}

const SORT_COLUMNS: SortColumn[] = [
  { id: "name", header: "Task", value: (r) => r.name },
  { id: "category", header: "Category", value: (r) => r.category, hide: "hidden md:table-cell" },
  { id: "project", header: "Project", value: (r) => r.project, hide: "hidden lg:table-cell" },
  { id: "assignee", header: "Assigned to", value: (r) => r.assigneeName, hide: "hidden sm:table-cell" },
  { id: "due", header: "Due", value: (r) => r.dueDate, hide: "hidden md:table-cell" },
  { id: "status", header: "Status", value: (r) => TASK_STATUSES.indexOf(r.status) },
  { id: "completed", header: "Completed", value: (r) => r.completedDate, hide: "hidden xl:table-cell" },
];

interface SortState {
  columnId: string;
  direction: "asc" | "desc";
}

/** Nulls always sort last, whichever direction is active (same as DataTable). */
function compareValues(a: SortValue, b: SortValue): number {
  if (a === null) return b === null ? 0 : 1;
  if (b === null) return -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b));
}

function sortRows(rows: TaskRow[], sort: SortState | null, fallback: (a: TaskRow, b: TaskRow) => number): TaskRow[] {
  const column = SORT_COLUMNS.find((c) => c.id === sort?.columnId);
  if (!column || !sort) return [...rows].sort(fallback);
  const factor = sort.direction === "desc" ? -1 : 1;
  return [...rows].sort((a, b) => {
    const [x, y] = [column.value(a), column.value(b)];
    if (x === null || y === null) return compareValues(x, y);
    return compareValues(x, y) * factor;
  });
}

/** Rows shown per group before "Show all". */
const GROUP_LIMIT = { todo: 25, inProgress: 25, completed: 10 } as const;
type GroupId = keyof typeof GROUP_LIMIT;

const TH = "h-10 px-5 text-left text-xs font-medium text-ink-quiet whitespace-nowrap";
const TD = "px-5 py-2.5 align-middle text-[13px] text-ink-body";

/** Grey for to do, blue for in progress, green for done: the same tones as the status pills below. */
const GROUP_TONE = {
  todo: { row: "bg-tone-neutral-bg/60", bar: "bg-status-neutral", label: "text-tone-neutral-fg", count: "bg-tone-neutral-bg text-tone-neutral-fg ring-1 ring-[#d1d5db]" },
  inProgress: { row: "bg-tone-info-bg/60", bar: "bg-status-info", label: "text-tone-info-fg", count: "bg-tone-info-bg text-tone-info-fg ring-1 ring-[#b3dbff]" },
  completed: { row: "bg-tone-good-bg/60", bar: "bg-status-good", label: "text-tone-good-fg", count: "bg-tone-good-bg text-tone-good-fg ring-1 ring-[#86efac]" },
} as const;

function GroupHeader({
  name,
  count,
  span,
  tone,
}: {
  name: string;
  count: number;
  span: number;
  tone: keyof typeof GROUP_TONE;
}) {
  const style = GROUP_TONE[tone];
  return (
    <tr className={cn("border-t border-line", style.row)}>
      <th colSpan={span} scope="rowgroup" className="relative h-10 px-5 text-left">
        <span aria-hidden className={cn("absolute inset-y-0 left-0 w-[3px]", style.bar)} />
        <span className="flex items-center gap-2">
          <span className={cn("text-xs font-bold tracking-[0.06em] uppercase", style.label)}>{name}</span>
          <span className={cn("inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold tabular-nums", style.count)}>
            {count}
            <span className="sr-only"> {count === 1 ? "task" : "tasks"}</span>
          </span>
        </span>
      </th>
    </tr>
  );
}

function MoreRow({ total, limit, expanded, onToggle }: { total: number; limit: number; expanded: boolean; onToggle: () => void }) {
  if (total <= limit) return null;
  return (
    <tr className="border-t border-line-soft">
      <td colSpan={7} className="px-5 py-2">
        <button type="button" onClick={onToggle} aria-expanded={expanded} className="text-[13px] font-medium text-primary hover:underline">
          {expanded ? "Show fewer" : `Show all ${formatNumber(total)}`}
        </button>
      </td>
    </tr>
  );
}

function TaskLine({ row }: { row: TaskRow }) {
  const meta = STATUS_META[row.status];
  return (
    <tr className="border-t border-line-soft transition-colors hover:bg-surface-subtle">
      <td className="min-w-[260px] px-5 py-2.5 align-middle text-sm font-medium text-ink">
        <ExternalLink href={row.url} className="text-ink hover:text-primary">
          {row.name}
        </ExternalLink>
      </td>
      <td className={`${TD} hidden md:table-cell`}>
        <Tag>{row.category}</Tag>
      </td>
      <td className={`${TD} hidden lg:table-cell`}>{row.project}</td>
      <td className={`${TD} hidden sm:table-cell whitespace-nowrap`}>{row.assigneeName}</td>
      <td className={`${TD} hidden md:table-cell whitespace-nowrap tabular-nums`}>{formatDate(row.dueDate)}</td>
      <td className={TD}>
        <StatusBadge tone={meta.tone} label={meta.label} />
      </td>
      <td className={`${TD} hidden xl:table-cell whitespace-nowrap tabular-nums`}>{formatDate(row.completedDate)}</td>
    </tr>
  );
}

type TaskView = "list" | "board";
const VIEW_KEY = "rla.tasks.view";

/** The board's columns: the list's groups side by side, in the same tones. */
const BOARD_LIMIT = { todo: 50, inProgress: 50, completed: 15 } as const;

function TaskCard({ row }: { row: TaskRow }) {
  const done = row.status === "completed";
  return (
    <article className="group relative flex flex-col gap-1.5 rounded-[10px] border border-input bg-card px-3 py-2.5 transition-colors hover:border-[#C9CED6] hover:bg-[#FCFCFD]">
      {/* The title link stretches over the card, so a click anywhere opens the task in Teamwork. */}
      <ExternalLink
        href={row.url}
        className="text-[13px] leading-[1.35] font-semibold text-ink after:absolute after:inset-0 after:rounded-[10px] group-hover:text-primary"
      >
        {row.name}
      </ExternalLink>
      <div className="flex flex-wrap items-center gap-1.5">
        <Tag className="h-5 text-[11px]">{row.category}</Tag>
      </div>
      <div className="flex items-center justify-between gap-2 text-[11px] text-ink-quiet">
        <span className="min-w-0 truncate">{row.assigneeName}</span>
        <span className="flex shrink-0 items-center gap-1 tabular-nums">
          <CalendarDays className="size-3" aria-hidden />
          <span className="sr-only">{done ? "Completed " : "Due "}</span>
          {formatDate(done ? row.completedDate ?? row.dueDate : row.dueDate)}
        </span>
      </div>
    </article>
  );
}

function TaskBoard({
  groups,
  showAll,
  onToggle,
}: {
  groups: { id: GroupId; name: string; rows: TaskRow[] }[];
  showAll: Record<GroupId, boolean>;
  onToggle: (id: GroupId) => void;
}) {
  return (
    <div
      role="region"
      aria-label="Task board, scroll sideways on small screens"
      tabIndex={0}
      className="scroll-thin overflow-x-auto px-5 pt-4 pb-5 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
    >
      <div className="grid min-w-[760px] grid-cols-3 items-start gap-4">
        {groups.map((group) => {
          const style = GROUP_TONE[group.id];
          const visible = showAll[group.id] ? group.rows : group.rows.slice(0, BOARD_LIMIT[group.id]);
          const headingId = `task-column-${group.id}`;
          return (
            <section
              key={group.id}
              aria-labelledby={headingId}
              className="flex max-h-[calc(100dvh-12rem)] min-h-40 flex-col gap-2 rounded-xl border border-border bg-[#F9FAFB] p-2.5"
            >
              <header className={cn("relative flex items-center gap-2 overflow-hidden rounded-lg px-2.5 py-1.5", style.row)}>
                <span aria-hidden className={cn("absolute inset-y-0 left-0 w-[3px]", style.bar)} />
                <h3 id={headingId} className={cn("text-xs font-bold tracking-[0.06em] uppercase", style.label)}>
                  {group.name}
                </h3>
                <span className={cn("ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold tabular-nums", style.count)}>
                  {group.rows.length}
                  <span className="sr-only"> {group.rows.length === 1 ? "task" : "tasks"}</span>
                </span>
              </header>
              <ul className="scroll-thin relative -mx-1 flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-1 pb-0.5">
                {group.rows.length === 0 ? (
                  <li className="px-1 py-3.5 text-center text-xs text-ink-quiet">No tasks</li>
                ) : (
                  visible.map((row) => (
                    <li key={row.id}>
                      <TaskCard row={row} />
                    </li>
                  ))
                )}
              </ul>
              {group.rows.length > BOARD_LIMIT[group.id] ? (
                <button
                  type="button"
                  onClick={() => onToggle(group.id)}
                  aria-expanded={showAll[group.id]}
                  className="self-start px-1 text-[13px] font-medium text-primary hover:underline"
                >
                  {showAll[group.id] ? "Show fewer" : `Show all ${formatNumber(group.rows.length)}`}
                </button>
              ) : null}
            </section>
          );
        })}
      </div>
    </div>
  );
}

export function WorkTracker({
  rows,
  counts,
  byCategory,
  periodText,
}: {
  rows: TaskRow[];
  counts: TaskCounts;
  byCategory: CategoryCount[];
  periodText: string;
}) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState(ALL);
  const [category, setCategory] = useState(ALL);
  const [view, setView] = useState<TaskView>("list");

  // Remember the view on this browser. Storage can be blocked; the list is the fallback.
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read once after hydration, so server and client first render match
      if (window.localStorage.getItem(VIEW_KEY) === "board") setView("board");
    } catch {
      // No storage: stay on the list.
    }
  }, []);
  function changeView(next: TaskView) {
    setView(next);
    try {
      window.localStorage.setItem(VIEW_KEY, next);
    } catch {
      // No storage: the choice lasts until the page is left.
    }
  }

  // Categories come from the data, so the filter matches the real task lists.
  const categoryOptions = useMemo(() => {
    const names = [...new Set(rows.map((row) => row.category))].sort((a, b) => a.localeCompare(b));
    return names.map((value) => ({ value, label: value }));
  }, [rows]);

  const filtered = useMemo(
    () => filterTasks(rows, { query, status, category }),
    [rows, query, status, category],
  );

  const [sort, setSort] = useState<SortState | null>(null);
  const [showAll, setShowAll] = useState<Record<GroupId, boolean>>({ todo: false, inProgress: false, completed: false });

  // One group per status, in workflow order; open work by due date, done work newest first.
  const groups = useMemo(
    () =>
      [
        { id: "todo", name: "To do", rows: sortRows(filtered.filter((row) => row.status === "todo"), sort, byDue) },
        { id: "inProgress", name: "In progress", rows: sortRows(filtered.filter((row) => row.status === "in-progress"), sort, byDue) },
        { id: "completed", name: "Completed", rows: sortRows(filtered.filter((row) => row.status === "completed"), sort, byCompletedDesc) },
      ] satisfies { id: GroupId; name: string; rows: typeof filtered }[],
    [filtered, sort],
  );

  function toggleSort(columnId: string) {
    setSort((current) =>
      current?.columnId === columnId
        ? { columnId, direction: current.direction === "asc" ? "desc" : "asc" }
        : { columnId, direction: "asc" },
    );
  }

  const completion = toProgress(counts.completed, counts.total);
  const isFiltered = query.trim() !== "" || status !== ALL || category !== ALL;
  const clear = () => {
    setQuery("");
    setStatus(ALL);
    setCategory(ALL);
  };

  return (
    <>
      <MetricGrid>
        <MetricCard
          tone="green"
          label="Completed"
          value={formatNumber(counts.completed)}
          suffix={`/${formatNumber(counts.total)}`}
          footer={<ProgressBar tone="good" label="Tasks completed" progress={completion} />}
          detail={`${completion.percent}% of tasks in this period`}
        />
        <MetricCard tone="blue" label="In progress" value={formatNumber(counts.inProgress)} detail="Being worked on now" />
        <MetricCard label="To do" value={formatNumber(counts.todo)} detail="Not started yet" />
      </MetricGrid>

      <Panel
        flush
        id="tasks"
        title="Tasks"
        description={`Live from Teamwork · ${periodText}`}
        actions={
          <SegmentedControl
            label="Task view"
            value={view}
            onChange={changeView}
            options={[
              { value: "list", label: "List", icon: List },
              { value: "board", label: "Board", icon: KanbanSquare },
            ]}
          />
        }
        toolbar={
          <div className="flex flex-col flex-wrap gap-2 sm:flex-row sm:items-center">
            <SearchInput value={query} onChange={setQuery} placeholder="Search tasks, projects, people" />
            <FilterSelect label="Filter by status" allLabel="All statuses" value={status} options={STATUS_OPTIONS} onChange={setStatus} />
            <FilterSelect label="Filter by category" allLabel="All categories" value={category} options={categoryOptions} onChange={setCategory} />
            {isFiltered ? (
              <Button type="button" variant="ghost" onClick={clear} className="text-primary">
                Clear filters
              </Button>
            ) : null}
            <span className="text-xs text-ink-quiet sm:ml-auto" aria-live="polite">
              Showing {formatNumber(filtered.length)} {filtered.length === 1 ? "task" : "tasks"}
            </span>
          </div>
        }
      >
        {filtered.length === 0 ? (
          <EmptyState
            title={rows.length === 0 ? "No tasks in this period" : "No tasks match"}
            description={
              rows.length === 0
                ? "Pick another period from the selector in the top bar."
                : "Try a different search, status, or category."
            }
          />
        ) : view === "board" ? (
          <TaskBoard
            groups={groups}
            showAll={showAll}
            onToggle={(id) => setShowAll((current) => ({ ...current, [id]: !current[id] }))}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <caption className="sr-only">SEO tasks, {periodText}</caption>
              <thead>
                <tr>
                  {SORT_COLUMNS.map((column) => {
                    const active = sort?.columnId === column.id;
                    const Icon = !active ? ChevronsUpDown : sort.direction === "asc" ? ArrowUp : ArrowDown;
                    return (
                      <th
                        key={column.id}
                        scope="col"
                        aria-sort={active ? (sort.direction === "asc" ? "ascending" : "descending") : undefined}
                        className={`${TH} ${column.hide ?? ""}`}
                      >
                        <button
                          type="button"
                          onClick={() => toggleSort(column.id)}
                          className={`inline-flex items-center gap-1 rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring ${active ? "text-ink" : ""}`}
                        >
                          {column.header}
                          <Icon className="size-3.5" aria-hidden />
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              {groups.map((group) =>
                group.rows.length > 0 ? (
                  <tbody key={group.id}>
                    <GroupHeader name={group.name} count={group.rows.length} span={7} tone={group.id} />
                    {(showAll[group.id] ? group.rows : group.rows.slice(0, GROUP_LIMIT[group.id])).map((row) => (
                      <TaskLine key={row.id} row={row} />
                    ))}
                    <MoreRow
                      total={group.rows.length}
                      limit={GROUP_LIMIT[group.id]}
                      expanded={showAll[group.id]}
                      onToggle={() => setShowAll((current) => ({ ...current, [group.id]: !current[group.id] }))}
                    />
                  </tbody>
                ) : null,
              )}
            </table>
          </div>
        )}
      </Panel>

      {byCategory.length > 0 ? (
        <Panel title="Tasks by category" description="How much of each kind of work is done">
          <RankedBars
            label="Tasks by category"
            rows={byCategory.map((row) => ({
              label: row.category,
              value: row.total,
              display: `${row.completed} of ${row.total} done`,
            }))}
          />
        </Panel>
      ) : null}
    </>
  );
}
