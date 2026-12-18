"use client";

import { useState } from "react";
import { TrendingUp } from "lucide-react";
import { DataTable, type Column } from "@/components/data/data-table";
import { EmptyState } from "@/components/data/empty-state";
import { DeltaIndicator, MetricCard, MetricGrid, type MetricDelta } from "@/components/data/metric-card";
import { Panel } from "@/components/data/panel";
import { SearchInput } from "@/components/data/search-input";
import { SegmentedControl } from "@/components/data/segmented-control";
import { StatusBadge } from "@/components/data/status-badge";
import { AgentStatusBadge } from "@/features/ai-agents/agent-status-badge";
import { RunAgentButton } from "@/features/ai-agents/run-agent-button";
import type { RankAgentData } from "@/lib/data/rank-agent";
import { formatDate, formatDateTime, formatNumber } from "@/lib/format";
import type { StatusTone } from "@/lib/types";
import { runRankAgentNow } from "@/server/agents/rank/actions";
import type { Movement, RankedKeyword } from "@/server/agents/rank/rules";

/** The Keyword Rank Agent: last week's Google positions against the week before. */

const MOVEMENT: Record<Movement, { label: string; tone: StatusTone }> = {
  up: { label: "Moved up", tone: "good" },
  "entered-top-10": { label: "Entered top 10", tone: "good" },
  down: { label: "Moved down", tone: "critical" },
  "left-top-10": { label: "Left top 10", tone: "critical" },
  new: { label: "New", tone: "info" },
  lost: { label: "No longer shown", tone: "neutral" },
};

type Filter = "up" | "down" | "new" | "lost" | "all";
const IN_FILTER: Record<Filter, (movement: Movement | null) => boolean> = {
  up: (movement) => movement === "up" || movement === "entered-top-10",
  down: (movement) => movement === "down" || movement === "left-top-10",
  new: (movement) => movement === "new",
  lost: (movement) => movement === "lost",
  all: () => true,
};

const position = (value: number | null) => (value === null ? "—" : value.toFixed(1));

function against(now: number, before: number): MetricDelta {
  const diff = now - before;
  return { text: formatNumber(Math.abs(diff)), direction: diff > 0 ? "up" : diff < 0 ? "down" : "flat" };
}

const COLUMNS: Column<RankedKeyword>[] = [
  {
    id: "query",
    header: "Search",
    sortValue: (row) => row.query,
    cell: (row) => (
      <span className="flex min-w-[160px] flex-wrap items-center gap-1.5 whitespace-normal">
        <span className="font-medium break-words text-ink">{row.query}</span>
        {row.movement ? <StatusBadge tone={MOVEMENT[row.movement].tone} label={MOVEMENT[row.movement].label} variant="tag" /> : null}
      </span>
    ),
  },
  { id: "position", header: "Position", align: "right", sortValue: (row) => row.position, cell: (row) => <b className="font-semibold">{position(row.position)}</b> },
  { id: "previous", header: "Week before", align: "right", hideBelow: "sm", sortValue: (row) => row.previousPosition, cell: (row) => position(row.previousPosition) },
  {
    id: "change",
    header: "Change",
    align: "right",
    sortValue: (row) => row.change,
    cell: (row) =>
      row.change === null || row.change === 0 ? (
        "—"
      ) : (
        <DeltaIndicator delta={{ text: Math.abs(row.change).toFixed(1), direction: row.change > 0 ? "up" : "down" }} />
      ),
  },
  { id: "impressions", header: "Impressions", align: "right", hideBelow: "md", sortValue: (row) => row.impressions, cell: (row) => formatNumber(row.impressions) },
  { id: "clicks", header: "Clicks", align: "right", hideBelow: "md", sortValue: (row) => row.clicks, cell: (row) => formatNumber(row.clicks) },
];

export function RankView({ agentName, purpose, data }: { agentName: string; purpose: string; data: RankAgentData }) {
  const [filter, setFilter] = useState<Filter>("up");
  const [query, setQuery] = useState("");
  const { lastRun, error } = data;
  const result = lastRun?.result;
  const up = result ? result.counts.up + result.counts["entered-top-10"] : 0;
  const down = result ? result.counts.down + result.counts["left-top-10"] : 0;

  const needle = query.trim().toLowerCase();
  const rows = (result?.keywords ?? []).filter((row) => IN_FILTER[filter](row.movement) && (!needle || row.query.includes(needle)));

  return (
    <div className="flex flex-col gap-5">
      <Panel
        title={agentName}
        description={purpose}
        actions={
          <>
            <AgentStatusBadge status="live" />
            {data.canRun ? <RunAgentButton running={data.running} start={runRankAgentNow} quick /> : null}
          </>
        }
      >
        <div className="flex flex-col gap-1.5 text-[13px] text-ink-body">
          {error ? (
            <p className="text-tone-critical-fg">
              The run on {formatDateTime(error.at)} failed: {error.message}
            </p>
          ) : null}
          <p>
            {lastRun && result
              ? `Last run ${formatDateTime(lastRun.finishedAt)}: compared ${formatDate(result.week.from)} – ${formatDate(result.week.to)} with the seven days before.`
              : "The agent has not finished a run yet. It runs every Monday."}{" "}
            Next run {formatDateTime(data.nextRunAt)}.
          </p>
        </div>
      </Panel>

      {result ? (
        <>
          <MetricGrid>
            <MetricCard label="Moved up" value={formatNumber(up)} tone="green" detail={`${formatNumber(result.counts["entered-top-10"])} entered the top 10`} />
            <MetricCard label="Moved down" value={formatNumber(down)} tone="amber" detail={`${formatNumber(result.counts["left-top-10"])} left the top 10`} />
            <MetricCard
              label="Searches in the top 10"
              value={formatNumber(result.totals.top10)}
              tone="blue"
              delta={against(result.totals.top10, result.previousTotals.top10)}
              detail="vs the week before"
            />
            <MetricCard
              label="Searches we show up for"
              value={formatNumber(result.totals.keywords)}
              tone="blue"
              delta={against(result.totals.keywords, result.previousTotals.keywords)}
              detail="vs the week before"
            />
          </MetricGrid>

          <Panel
            title="Keyword positions"
            description="Average position in Google last week. 1 is the top of the first page; 10 is about the bottom of it."
            flush
            toolbar={
              <div className="flex flex-wrap items-center gap-2">
                <SegmentedControl
                  label="Movement"
                  className="max-w-full overflow-x-auto overflow-y-hidden [scrollbar-width:none]"
                  value={filter}
                  onChange={setFilter}
                  options={[
                    { value: "up", label: `Up (${formatNumber(up)})` },
                    { value: "down", label: `Down (${formatNumber(down)})` },
                    { value: "new", label: `New (${formatNumber(result.counts.new)})` },
                    { value: "lost", label: `Lost (${formatNumber(result.counts.lost)})` },
                    { value: "all", label: "All" },
                  ]}
                />
                <SearchInput value={query} onChange={setQuery} placeholder="Search keywords" className="sm:w-[240px]" />
              </div>
            }
          >
            <DataTable
              key={filter}
              caption="Keyword positions"
              columns={COLUMNS}
              rows={rows}
              getRowId={(row) => row.query}
              defaultSort={filter === "lost" ? { columnId: "previous", direction: "asc" } : { columnId: "impressions", direction: "desc" }}
              pageSize={20}
              emptyTitle="No searches here"
              emptyDescription={needle ? "Try a different search." : "No search moved this way last week."}
              bare
            />
            {filter === "all" && result.omitted > 0 ? (
              <p className="border-t border-line-soft px-5 py-3 text-xs text-ink-quiet">
                Shows every search that moved, then the most shown. {formatNumber(result.omitted)} rarely shown searches are left out.
              </p>
            ) : null}
          </Panel>
        </>
      ) : (
        <Panel title="Keyword positions">
          <EmptyState icon={TrendingUp} title="No results yet" description="Rankings appear here after the agent's first run." />
        </Panel>
      )}

      <Panel title="How the agent works" headingLevel={2}>
        <ul className="list-disc space-y-1.5 pl-4 text-[13px] leading-normal text-ink-body marker:text-ink-quiet">
          <li>Every Monday at 7:30 UTC it reads our positions from Google Search Console. Google&apos;s figures settle after three days, so the week ends three days before the run.</li>
          <li>A search counts as moved when its average position changed by three or more, or by one or more across the top-10 line.</li>
          <li>Both weeks need at least 10 impressions, as positions with fewer jump around by chance.</li>
          <li>It covers the searches our site shows up for. It cannot see competitors, or searches where we do not appear.</li>
          <li>The bell shows a summary after each run. You can turn it off in Settings.</li>
        </ul>
      </Panel>
    </div>
  );
}
