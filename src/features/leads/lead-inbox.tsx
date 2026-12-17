"use client";

import { PeriodLink } from "@/components/layout/period-link";
import { ChevronRight, FileInput } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DataTable, type Column } from "@/components/data/data-table";
import { Panel } from "@/components/data/panel";
import { PageBody, PageHeader } from "@/components/layout/page-header";
import { formatDate } from "@/lib/format";
import type { Lead } from "@/lib/types";
import type { DateRange } from "@/lib/date-range";
import { LeadDrawer, openLead, openLeadOnClick } from "./lead-drawer";
import { LeadFilterBar, useFilteredLeads } from "./lead-filters";
import { LeadSummary } from "./lead-summary";
import { LEAD_COLUMNS, leadColumn } from "@/lib/domain/lead-columns";
import { ColumnPill, LeadViewSwitch, SourceIcon } from "./lead-ui";
import { useLeads } from "./leads-store";
import { PipelineUnavailable } from "./pipeline-unavailable";

const columnOf = (lead: Lead) => leadColumn(lead.submission?.columnId);

const COLUMNS: Column<Lead>[] = [
  {
    id: "name",
    header: "Name",
    sortValue: (lead) => lead.name,
    cell: (lead) => (
      <div className="flex max-w-[280px] min-w-[140px] flex-col items-start sm:min-w-[200px] leading-[1.35]">
        <PeriodLink
          href={`/leads/${lead.id}`}
          onClick={openLeadOnClick(lead.id)}
          className="max-w-full truncate rounded-sm text-sm font-medium text-ink outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
        >
          {lead.name}
        </PeriodLink>
        {/* Older leads have only a company, which is then also the name; do not repeat it. */}
        {lead.company && lead.company !== lead.name ? (
          <span className="max-w-full truncate text-xs text-ink-quiet">{lead.company}</span>
        ) : null}
      </div>
    ),
  },
  {
    id: "email",
    header: "Email",
    hideBelow: "md",
    sortValue: (lead) => lead.email,
    cell: (lead) => <span className="text-ink-body">{lead.email ?? "—"}</span>,
  },
  {
    id: "source",
    header: "Came from",
    hideBelow: "lg",
    sortValue: (lead) => lead.attribution.source,
    cell: (lead) => (
      <div className="flex items-center gap-2">
        <SourceIcon source={lead.attribution.source} />
        <div className="flex min-w-0 flex-col leading-[1.35]">
          <span>{lead.attribution.source}</span>
          {lead.attribution.heardFrom ? (
            <span className="max-w-[200px] truncate text-xs text-ink-quiet" title={lead.attribution.heardFrom}>
              Heard from {lead.attribution.heardFrom}
            </span>
          ) : null}
        </div>
      </div>
    ),
  },
  {
    id: "submitted",
    header: "Sent",
    hideBelow: "sm",
    sortValue: (lead) => lead.submittedAt,
    cell: (lead) => <span className="tabular-nums">{lead.submittedAt ? formatDate(lead.submittedAt) : "No date"}</span>,
  },
  {
    id: "form",
    header: "Form",
    sortValue: (lead) => lead.formName,
    cell: (lead) => <span className="block max-w-[200px] truncate text-ink-body">{lead.formName ?? "—"}</span>,
  },
  {
    id: "stage",
    header: "Stage",
    sortValue: (lead) => LEAD_COLUMNS.indexOf(columnOf(lead)),
    cell: (lead) => <ColumnPill columnId={columnOf(lead).id} />,
  },
  {
    id: "tagged-by",
    header: "Tagged by",
    hideBelow: "xl",
    sortValue: (lead) => lead.submission?.taggedBy ?? null,
    cell: (lead) => (
      <span className="block max-w-[180px] truncate text-ink-body">{lead.submission?.taggedBy ?? "—"}</span>
    ),
  },
  {
    // The design's row arrow. Rows open on click; the name cell holds the real link.
    id: "open",
    header: "Open lead",
    srOnlyHeader: true,
    width: "2.5rem",
    align: "right",
    cell: () => <ChevronRight className="ml-auto size-4 text-[#9ca3af]" aria-hidden />,
  },
];

/** The list follows the topbar date range: only leads sent in `range` are shown. */
export function LeadInbox({ range, periodText }: { range: DateRange; periodText: string }) {
  const { leads, error } = useLeads();
  const { rows, filtered } = useFilteredLeads(leads, range);

  return (
    <PageBody>
      <PageHeader title="Lead Inbox" />
      <LeadSummary range={range} periodText={periodText} />
      <Panel
        id="all-leads"
        title="All leads"
        description={`Website submissions tagged as leads, sent in this period (${periodText}), newest first. Tag or untag them on the Submissions page.`}
        actions={
          <>
            <Button variant="outline" size="sm" asChild>
              <PeriodLink href="/submissions">
                <FileInput aria-hidden />
                Go to Submissions
              </PeriodLink>
            </Button>
            <LeadViewSwitch view="list" />
          </>
        }
        flush
        toolbar={<LeadFilterBar leads={leads} shown={rows.length} />}
      >
        {error ? <PipelineUnavailable message={error} /> : null}
        <DataTable
          caption="Leads"
          columns={COLUMNS}
          rows={rows}
          getRowId={(lead) => lead.id}
          onRowClick={(lead) => openLead(lead.id)}
          defaultSort={{ columnId: "submitted", direction: "desc" }}
          emptyTitle={filtered ? "No leads match" : "No leads in this period"}
          emptyDescription={
            filtered
              ? "Try a different search, or clear a filter."
              : "Tag a submission as a lead on the Submissions page, or pick a longer period at the top."
          }
          bare
          footerSummary
        />
      </Panel>
      <LeadDrawer />
    </PageBody>
  );
}
