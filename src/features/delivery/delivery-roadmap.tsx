"use client";

import { useEffect, useId, useState } from "react";
import { CalendarDays, CircleCheck, ChevronRight, Circle, KanbanSquare, List } from "lucide-react";
import { Panel } from "@/components/data/panel";
import { PhaseBadge } from "@/components/data/phase-badge";
import { ProgressBar } from "@/components/data/progress-bar";
import { SegmentedControl } from "@/components/data/segmented-control";
import { StatusBadge } from "@/components/data/status-badge";
import { DataTable, type Column } from "@/components/data/data-table";
import { formatDate } from "@/lib/format";
import { DELIVERY_STATUS_META, moduleProgress } from "@/lib/domain/delivery";
import type { DeliveryModule, DeliveryStatus, Phase, Progress } from "@/lib/types";
import { cn } from "@/lib/utils";

export interface PhaseSection {
  phase: Phase;
  title: string;
  progress: Progress;
  modules: DeliveryModule[];
}

type RoadmapView = "list" | "board";
const VIEW_KEY = "rla.delivery-roadmap.view";

export function DeliveryRoadmap({ sections }: { sections: PhaseSection[] }) {
  const [view, setView] = useState<RoadmapView>("list");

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

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-ink-quiet">
          Progress is the share of each module&apos;s delivery steps that are finished. Planned dates stay “To be
          confirmed” until they are confirmed.
        </p>
        <SegmentedControl
          label="Delivery roadmap view"
          value={view}
          onChange={changeView}
          options={[
            { value: "list", label: "List", icon: List },
            { value: "board", label: "Board", icon: KanbanSquare },
          ]}
        />
      </div>
      {view === "board" ? (
        <DeliveryBoard sections={sections} />
      ) : (
        <div className="flex flex-col gap-8">
          {sections.map((section) => (
            <PhaseTable key={section.phase} section={section} />
          ))}
        </div>
      )}
    </div>
  );
}

// ---- Board: every module by status ------------------------------------------

/** Left to right in the order work moves. */
const BOARD_COLUMNS: readonly DeliveryStatus[] = ["not-started", "frontend-preview", "in-progress", "in-review", "complete"];

/** Column colours, matching each status badge's tone. */
const COLUMN_TONE: Record<DeliveryStatus, { row: string; label: string; count: string }> = {
  "not-started": { row: "bg-tone-neutral-bg/60", label: "text-tone-neutral-fg", count: "bg-tone-neutral-bg text-tone-neutral-fg ring-1 ring-[#d1d5db]" },
  "frontend-preview": { row: "bg-tone-info-bg/60", label: "text-tone-info-fg", count: "bg-tone-info-bg text-tone-info-fg ring-1 ring-[#b3dbff]" },
  "in-progress": { row: "bg-tone-warning-bg/60", label: "text-tone-warning-fg", count: "bg-tone-warning-bg text-tone-warning-fg ring-1 ring-[#fcd34d]" },
  "in-review": { row: "bg-tone-serious-bg/60", label: "text-tone-serious-fg", count: "bg-tone-serious-bg text-tone-serious-fg ring-1 ring-[#fdba74]" },
  complete: { row: "bg-tone-good-bg/60", label: "text-tone-good-fg", count: "bg-tone-good-bg text-tone-good-fg ring-1 ring-[#86efac]" },
};

function ModuleCard({ module }: { module: DeliveryModule }) {
  const progress = moduleProgress(module);
  return (
    <article className="flex flex-col gap-2.5 rounded-[10px] border border-input bg-card px-3 py-2.5">
      <div className="flex items-start justify-between gap-2">
        <ModuleName module={module} />
        <PhaseBadge phase={module.phase} />
      </div>
      <ProgressBar
        progress={progress}
        label={`${module.name} progress`}
        showLabel
        tone={progress.percent === 100 ? "good" : "info"}
      />
      <p className="flex items-center gap-1.5 border-t border-line-soft pt-2 text-xs text-ink-quiet">
        <CalendarDays className="size-3.5 shrink-0" aria-hidden />
        {module.plannedDate ? formatDate(module.plannedDate) : "To be confirmed"}
      </p>
    </article>
  );
}

/** All phases on one board, a column per status; within a column, phase order then roadmap order. */
function DeliveryBoard({ sections }: { sections: PhaseSection[] }) {
  const modules = sections.flatMap((section) => section.modules);
  const columns = BOARD_COLUMNS.map((status) => ({
    status,
    meta: DELIVERY_STATUS_META[status],
    items: modules.filter((module) => module.status === status),
  }));

  return (
    <div
      role="region"
      aria-label="Delivery board, scroll sideways on small screens"
      tabIndex={0}
      className="scroll-thin -mx-1 overflow-x-auto px-1 pb-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="grid auto-cols-[minmax(17rem,1fr)] grid-flow-col items-start gap-4">
        {columns.map((column) => {
          const headingId = `delivery-column-${column.status}`;
          const tone = COLUMN_TONE[column.status];
          return (
            <section
              key={column.status}
              aria-labelledby={headingId}
              className="flex min-h-40 flex-col gap-2 rounded-xl border border-border bg-[#F9FAFB] p-2.5 dark:bg-muted/40"
            >
              <header className={cn("flex items-center gap-2 rounded-lg px-2.5 py-1.5", tone.row)}>
                <h3 id={headingId} className={cn("text-xs font-bold tracking-[0.06em] uppercase", tone.label)}>
                  {column.meta.label}
                </h3>
                <span
                  className={cn(
                    "ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold tabular-nums",
                    tone.count,
                  )}
                >
                  {column.items.length}
                  <span className="sr-only"> {column.items.length === 1 ? "module" : "modules"}</span>
                </span>
              </header>
              <ul className="flex flex-col gap-2">
                {column.items.length === 0 ? (
                  <li className="px-1 py-3.5 text-center text-xs text-ink-quiet">No modules</li>
                ) : (
                  column.items.map((module) => (
                    <li key={module.id}>
                      <ModuleCard module={module} />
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

// ---- List: a table per phase --------------------------------------------------

function PhaseTable({ section }: { section: PhaseSection }) {
  const headingId = useId();

  const columns: Column<DeliveryModule>[] = [
    {
      id: "name",
      header: "Module",
      cell: (module) => <ModuleName module={module} />,
      sortValue: (module) => module.name,
    },
    {
      id: "phase",
      header: "Phase",
      hideBelow: "sm",
      cell: (module) => <PhaseBadge phase={module.phase} />,
    },
    {
      id: "date",
      header: "Planned date",
      hideBelow: "md",
      cell: (module) => (module.plannedDate ? formatDate(module.plannedDate) : "To be confirmed"),
    },
    {
      id: "status",
      header: "Status",
      cell: (module) => {
        const meta = DELIVERY_STATUS_META[module.status];
        return <StatusBadge tone={meta.tone} label={meta.label} />;
      },
    },
    {
      id: "progress",
      header: "Progress",
      cell: (module) => {
        const progress = moduleProgress(module);
        return (
          <ProgressBar
            progress={progress}
            label={`${module.name} progress`}
            showLabel
            tone={progress.percent === 100 ? "good" : "info"}
            className="min-w-28"
          />
        );
      },
    },
  ];

  return (
    <Panel
      id={headingId}
      title={section.title}
      description={`${section.progress.completed} of ${section.progress.total} steps finished`}
      actions={
        <div className="w-32 sm:w-64">
          <ProgressBar
            progress={section.progress}
            label={`${section.title} overall progress`}
            tone={section.progress.percent === 100 ? "good" : "info"}
          />
          <p className="mt-1 text-right text-xs text-ink-quiet">{section.progress.percent}%</p>
        </div>
      }
      flush
    >
      <DataTable
        bare
        caption={`${section.title} modules and their progress`}
        columns={columns}
        rows={section.modules}
        getRowId={(module) => module.id}
        pageSize={20}
        emptyTitle="No modules in this phase"
        emptyDescription="Modules appear here once they are added to the roadmap."
      />
    </Panel>
  );
}

/** A module name that expands to show its delivery steps. */
function ModuleName({ module }: { module: DeliveryModule }) {
  const [open, setOpen] = useState(false);
  const listId = useId();

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((value) => !value)}
        className="inline-flex items-center gap-1.5 rounded-sm text-left font-semibold text-ink outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ChevronRight
          className={cn("size-3.5 shrink-0 text-ink-quiet transition-transform", open && "rotate-90")}
          aria-hidden
        />
        {module.name}
      </button>
      <ul
        id={listId}
        hidden={!open}
        className={cn("flex-col gap-1.5 border-l border-line pl-3", open ? "flex" : "hidden")}
      >
        {module.steps.map((step, index) => (
          <li key={`${index}-${step.label}`} className="flex items-center gap-2 text-[13px]">
            {step.done ? (
              <CircleCheck className="size-3.5 shrink-0 text-status-good" aria-hidden />
            ) : (
              <Circle className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
            )}
            <span className={cn(step.done ? "text-ink-body" : "text-ink-quiet")}>
              <span className="sr-only">{step.done ? "Done: " : "Pending: "}</span>
              {step.label}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
