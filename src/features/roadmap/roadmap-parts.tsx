"use client";

import { ChevronDown } from "lucide-react";
import { kpiText, type GoalGroup } from "@/lib/domain/strategy";
import { formatNumber } from "@/lib/format";
import type { StatusTone } from "@/lib/types";
import { cn } from "@/lib/utils";

export function statusTone(status: string): StatusTone {
  const value = status.trim().toLowerCase();
  if (value === "completed" || value === "done") return "good";
  if (value === "in progress") return "info";
  if (value === "pending") return "warning";
  if (value === "in review") return "serious";
  if (value === "blocked" || value === "at risk") return "critical";
  return "neutral";
}

export type BarKind = "done" | "active" | "planned" | "other";

/** Where a status sits on the board: In Review counts as work under way, Pending and Backlog as not started yet. */
export function barKind(status: string): BarKind {
  const value = status.trim().toLowerCase();
  if (value === "completed" || value === "done") return "done";
  if (value === "in progress" || value === "in review") return "active";
  if (value === "planned" || value === "pending" || value === "backlog") return "planned";
  return "other";
}

/** True for a status the board column's name does not already say, such as Pending in the Planned column. */
export function needsStatusBadge(status: string): boolean {
  return !["planned", "in progress", "completed", "done"].includes(status.trim().toLowerCase());
}

/** A labelled meter; the bar caps at 100% while the label shows the real figure. */
export function Meter({ label, percent, tone = "info" }: { label: string; percent: number; tone?: "info" | "good" }) {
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

/** A percentage over a small meter, for a table cell; a dash when there is none. */
export function PercentCell({ label, percent, good, empty = "—" }: { label: string; percent: number | null; good: boolean; empty?: string }) {
  if (percent === null) return <span className="text-xs text-ink-quiet">{empty}</span>;
  return (
    <div className="flex w-24 flex-col gap-1">
      <span className={cn("text-[13px] leading-none font-semibold tabular-nums", good ? "text-tone-good-fg" : "text-tone-info-fg")}>
        {formatNumber(percent)}%
      </span>
      <Meter label={label} percent={percent} tone={good ? "good" : "info"} />
    </div>
  );
}

/** The goal's own progress: its strategies' KPIs in one unit, added up. */
export function GoalProgressSummary({ group, compact = false }: { group: GoalGroup; compact?: boolean }) {
  const { progress } = group;
  if (progress.target === null) return <span className="text-xs text-ink-quiet">No KPI set on its strategies</span>;
  const achieved = progress.achieved;
  return (
    <div className={cn("flex flex-col gap-1", compact ? "min-w-[180px]" : "min-w-[220px]")}>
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
      {compact ? null : (
        <p className="text-[11px] text-ink-quiet">
          {achieved === null ? "Nothing recorded yet · " : ""}
          {progress.counted > 1 ? `${progress.counted} strategies added up` : "From 1 strategy"}
          {progress.otherUnits.length > 0 ? ` · not added: ${progress.otherUnits.join(", ")}` : ""}
        </p>
      )}
    </div>
  );
}

/** The chevron of a collapsible group header. */
export function GroupChevron({ open }: { open: boolean }) {
  return (
    <ChevronDown
      className={cn("size-4 shrink-0 text-ink-quiet transition-transform duration-300 ease-out motion-reduce:transition-none", open ? "" : "-rotate-90")}
      aria-hidden
    />
  );
}
