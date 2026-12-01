"use client";

import { PeriodLink } from "@/components/layout/period-link";
import { useMemo, useState, type DragEvent } from "react";
import { FileInput } from "lucide-react";
import { ALL, FilterSelect } from "@/components/data/filter-select";
import { Panel } from "@/components/data/panel";
import { SearchInput } from "@/components/data/search-input";
import { PageBody, PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { LEAD_COLUMNS, DEFAULT_LEAD_COLUMN, type LeadColumn } from "@/lib/domain/lead-columns";
import { formatDate } from "@/lib/format";
import { LEAD_SOURCES, type Lead } from "@/lib/types";
import type { DateRange } from "@/lib/date-range";
import { cn } from "@/lib/utils";
import { LeadDrawer, openLeadOnClick } from "./lead-drawer";
import { filterLeads } from "./lead-logic";
import { LeadSummary } from "./lead-summary";
import { ACTIVE_FILTER_CLASS, ClearFiltersButton, LeadCardMenu, LeadViewSwitch, plural, SourceIcon } from "./lead-ui";
import { useLeads } from "./leads-store";
import { PipelineUnavailable } from "./pipeline-unavailable";

const SOURCE_OPTIONS = LEAD_SOURCES.map((source) => ({ value: source, label: source }));
/** The drag payload's type, so drops from elsewhere (files, text) are ignored. */
const DRAG_TYPE = "application/x-rla-lead";

/**
 * The Leads board: the same columns as the Teamwork Pipeline board, filled
 * with website leads and the deals added in Teamwork. Drag a card to another
 * column, or use its "Move to" menu. Like Teamwork's board it shows every open
 * deal whatever its date; the tiles above follow the topbar date range.
 */
export function LeadPipeline({ range, periodText }: { range: DateRange; periodText: string }) {
  const { leads, error, moveLead, deleteLead, addToTeamwork } = useLeads();
  const [search, setSearch] = useState("");
  const [source, setSource] = useState(ALL);

  const visible = useMemo(
    () => filterLeads(leads, { search, source, range: null, stage: ALL }),
    [leads, search, source],
  );
  const byColumn = useMemo(() => {
    const groups = new Map<string, Lead[]>(LEAD_COLUMNS.map((column) => [column.id, []]));
    for (const lead of visible) {
      const id = lead.submission?.columnId ?? DEFAULT_LEAD_COLUMN.id;
      groups.get(id)?.push(lead);
    }
    return groups;
  }, [visible]);
  const filtered = search.trim() !== "" || source !== ALL;

  return (
    <PageBody>
      <PageHeader title="Lead Pipeline" />
      <LeadSummary range={range} periodText={periodText} />
      <Panel
        id="all-leads"
        title="All leads"
        description="Every open deal, as on the Teamwork Pipeline board: website leads and deals added in Teamwork. Moves sync both ways."
        actions={
          <>
            <Button variant="outline" size="sm" asChild>
              <PeriodLink href="/submissions">
                <FileInput aria-hidden />
                Go to Submissions
              </PeriodLink>
            </Button>
            <LeadViewSwitch view="pipeline" />
          </>
        }
        flush
        toolbar={
          <div className="flex flex-col flex-wrap gap-2 sm:flex-row sm:items-center">
            <SearchInput value={search} onChange={setSearch} placeholder="Search lead, contact or email" />
            <FilterSelect
              label="Filter by source"
              allLabel="All sources"
              value={source}
              options={SOURCE_OPTIONS}
              onChange={setSource}
              className={source !== ALL ? ACTIVE_FILTER_CLASS : undefined}
            />
            {filtered ? (
              <ClearFiltersButton
                onClick={() => {
                  setSearch("");
                  setSource(ALL);
                }}
              />
            ) : null}
            <span className="text-xs text-ink-quiet sm:ml-auto">{plural(visible.length, "lead")}</span>
          </div>
        }
      >
        {error ? (
          <PipelineUnavailable message={error} />
        ) : (
          <div
            role="region"
            aria-label="Pipeline, scroll sideways for more columns"
            tabIndex={0}
            // Sideways only: columns scroll on their own, so the board itself never scrolls up and leaves a gap.
            className="scroll-thin relative overflow-x-auto overflow-y-hidden rounded-b-xl px-5 pt-4 pb-5 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          >
            <div className="flex w-max items-start gap-4">
              {LEAD_COLUMNS.map((column) => (
                <BoardColumn
                  key={column.id}
                  column={column}
                  leads={byColumn.get(column.id) ?? []}
                  onDropLead={(id) => moveLead(id, column.id)}
                  onMove={moveLead}
                  onDelete={deleteLead}
                  onAddToTeamwork={addToTeamwork}
                />
              ))}
            </div>
          </div>
        )}
      </Panel>
      <LeadDrawer />
    </PageBody>
  );
}

function BoardColumn({
  column,
  leads,
  onDropLead,
  onMove,
  onDelete,
  onAddToTeamwork,
}: {
  column: LeadColumn;
  leads: Lead[];
  onDropLead: (id: string) => void;
  onMove: (id: string, columnId: string) => void;
  onDelete: (id: string) => void;
  onAddToTeamwork: (id: string) => void;
}) {
  const headingId = `column-${column.id}`;
  const [over, setOver] = useState(false);

  function accepts(event: DragEvent) {
    return event.dataTransfer.types.includes(DRAG_TYPE);
  }

  return (
    <section
      aria-labelledby={headingId}
      onDragOver={(event) => {
        if (!accepts(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        if (!over) setOver(true);
      }}
      onDragLeave={(event) => {
        // Leaving for a child card is not leaving the column.
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(event) => {
        setOver(false);
        const id = event.dataTransfer.getData(DRAG_TYPE);
        if (!id) return;
        event.preventDefault();
        onDropLead(id);
      }}
      className={cn(
        "flex max-h-[calc(100dvh-12rem)] min-h-40 w-[288px] shrink-0 flex-col gap-2 rounded-xl border border-border bg-[#F9FAFB] p-2.5 transition-colors",
        over && "border-primary bg-tone-info-bg",
      )}
    >
      <header className="flex items-center gap-2 px-0.5 pt-0.5 pb-1">
        <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: column.color }} />
        <h3 id={headingId} className="min-w-0 truncate text-[13px] font-semibold text-ink" title={column.name}>
          {column.name}
        </h3>
        <span className="ml-auto text-xs font-semibold text-ink-body tabular-nums">
          {leads.length}
          <span className="sr-only"> {leads.length === 1 ? "lead" : "leads"}</span>
        </span>
      </header>
      {/* `relative` keeps the cards' screen-reader text inside this scrolling list; without it that text stretches the whole board. */}
      <ul className="scroll-thin relative -mx-1 flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-1 pb-0.5">
        {leads.length === 0 ? (
          <li className="rounded-lg border border-dashed border-border px-1 py-3.5 text-center text-xs text-ink-quiet">
            Drop a lead here
          </li>
        ) : (
          leads.map((lead) => (
            <li key={lead.id}>
              <LeadCard
                lead={lead}
                onMove={(columnId) => onMove(lead.id, columnId)}
                onDelete={() => onDelete(lead.id)}
                onAddToTeamwork={() => onAddToTeamwork(lead.id)}
              />
            </li>
          ))
        )}
      </ul>
    </section>
  );
}

function LeadCard({
  lead,
  onMove,
  onDelete,
  onAddToTeamwork,
}: {
  lead: Lead;
  onMove: (columnId: string) => void;
  onDelete: () => void;
  onAddToTeamwork: () => void;
}) {
  const [dragging, setDragging] = useState(false);
  return (
    // The name link stretches over the whole card, so a click anywhere opens the lead; the menu sits above it.
    <article
      draggable
      onDragStart={(event) => {
        event.dataTransfer.setData(DRAG_TYPE, lead.id);
        event.dataTransfer.effectAllowed = "move";
        setDragging(true);
      }}
      onDragEnd={() => setDragging(false)}
      className={cn(
        "group relative flex cursor-grab flex-col gap-1.5 rounded-[10px] border border-input bg-card px-3 py-2.5 transition-colors hover:border-[#C9CED6] hover:bg-[#FCFCFD] active:cursor-grabbing",
        dragging && "opacity-50",
      )}
    >
      <div className="flex items-start gap-1.5">
        <div className="flex min-w-0 flex-1 flex-col leading-[1.35]">
          <PeriodLink
            href={`/leads/${lead.id}`}
            onClick={openLeadOnClick(lead.id)}
            draggable={false}
            className="w-fit max-w-full truncate text-[13px] font-semibold text-ink outline-none group-hover:text-primary after:absolute after:inset-0 after:rounded-[10px] focus-visible:after:ring-2 focus-visible:after:ring-ring"
          >
            {lead.name}
          </PeriodLink>
          <p className="truncate text-xs text-ink-quiet">{lead.formName ?? "Website form"}</p>
        </div>
        <LeadCardMenu
          leadName={lead.name}
          columnId={lead.submission?.columnId ?? DEFAULT_LEAD_COLUMN.id}
          teamworkUrl={lead.submission?.teamworkUrl ?? null}
          onMove={onMove}
          onDelete={lead.origin === "teamwork" ? undefined : onDelete}
          onAddToTeamwork={onAddToTeamwork}
        />
      </div>
      <div className="flex items-center justify-between gap-2 text-[11px] text-ink-quiet">
        <span className="flex min-w-0 items-center gap-1.5">
          <SourceIcon source={lead.attribution.source} />
          <span className="truncate">{lead.attribution.source}</span>
        </span>
        {lead.submittedAt ? <span className="shrink-0 tabular-nums">{formatDate(lead.submittedAt)}</span> : null}
      </div>
    </article>
  );
}
