"use client";

import Image from "next/image";
import { Check, Download, Eye, FileText, Loader2 } from "lucide-react";
import { PeriodLink, usePeriodHref } from "@/components/layout/period-link";
import { Panel } from "@/components/data/panel";
import { DataTable, type Column } from "@/components/data/data-table";
import { SegmentedControl } from "@/components/data/segmented-control";
import { Button, buttonVariants } from "@/components/ui/button";
import type { ReportListRow, ReportPreview } from "@/lib/data/reports";
import { formatDate, formatMonth, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useReportDownload } from "./report-download";
import { REPORT_PAGES } from "./report-document";

const count = (value: number | null) => (value === null ? "—" : formatNumber(value));

/** What every monthly report contains (see report-document). */
const INCLUDED = [
  "Summary and key numbers",
  "Search performance",
  "Traffic",
  "Enquiries",
  "Leads and revenue",
  "Work completed",
  "Strategy progress",
  "What comes next",
];

/** The day a month's report became available: the first day of the next month. */
function availableOn(month: string): string {
  const [year, mon] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(year, mon, 1)).toISOString().slice(0, 10);
}

/** "Nov 1", or "Nov 1, 2025" outside the current year. */
function shortDate(value: string): string {
  const text = formatDate(value);
  return text.endsWith(`, ${new Date().getUTCFullYear()}`) ? text.replace(/, \d{4}$/, "") : text;
}

const BASE_COLUMNS: Column<ReportListRow>[] = [
  {
    id: "report",
    header: "Report",
    cell: () => (
      <span className="flex items-center gap-3 font-medium text-ink">
        <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-ink-quiet">
          <FileText className="size-4" />
        </span>
        Monthly report
      </span>
    ),
  },
  {
    id: "month",
    header: "Period",
    width: "13.75rem",
    cell: (row) => (
      <PeriodLink href={`/reports/${row.month}`} className="text-[13px] text-ink-body hover:text-primary hover:underline">
        {formatMonth(row.month)}
      </PeriodLink>
    ),
  },
  {
    id: "created",
    header: "Created",
    width: "16.25rem",
    hideBelow: "sm",
    cell: (row) => (
      <span className="text-[13px] text-ink-quiet">
        {row.finalizedAt ? `Finalised ${shortDate(row.finalizedAt)}` : `Created ${shortDate(availableOn(row.month))}`}
      </span>
    ),
  },
];

function DownloadButton({
  href,
  name,
  downloading,
  onDownload,
  size = "sm",
  className,
}: {
  /** The report page to print. */
  href: string;
  /** For screen readers: "the October 2026 report". */
  name: string;
  downloading: string | null;
  onDownload: (href: string) => void;
  size?: "sm" | "lg";
  className?: string;
}) {
  const busy = downloading === href;
  return (
    <Button
      variant={size === "lg" ? "default" : "outline"}
      size={size}
      className={cn(size === "lg" ? "font-semibold" : "text-ink-body", className)}
      onClick={() => onDownload(href)}
      disabled={downloading !== null}
      aria-label={`Download ${name} as a PDF`}
    >
      {busy ? <Loader2 aria-hidden className="animate-spin" /> : <Download aria-hidden />}
      {busy ? "Preparing…" : size === "lg" ? "Download PDF" : "Download"}
    </Button>
  );
}

function PreviewTile({ label, value }: { label: string; value: number | null }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-lg border border-line p-2.5">
      <span className="text-[10px] leading-tight text-ink-quiet">{label}</span>
      <span className="text-lg font-semibold tabular-nums text-ink">{count(value)}</span>
    </div>
  );
}

function SkeletonLines({ title, widths }: { title: string; widths: string[] }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[11px] font-semibold text-ink">{title}</span>
      {widths.map((width, index) => (
        <div key={index} className="h-1.5 rounded-[3px] bg-line" style={{ width }} />
      ))}
    </div>
  );
}

export interface ReportForPeriod {
  /** "Monthly report" for exactly one whole month, else "SEO report". */
  kind: string;
  /** "October 2026" or "Nov 2 – Dec 1, 2026". */
  title: string;
  /** The topbar period in words: "Last month · Oct 1 – 31, 2026". */
  period: string;
  preview: ReportPreview;
}

export function ReportList({ rows, report }: { rows: ReportListRow[]; report: ReportForPeriod }) {
  const sorted = [...rows].sort((a, b) => b.month.localeCompare(a.month));
  const withPeriod = usePeriodHref();
  // The report for the topbar period; the period travels in the address.
  const reportHref = withPeriod("/reports/preview");
  const { download, downloading } = useReportDownload();
  const columns: Column<ReportListRow>[] = [
    ...BASE_COLUMNS,
    {
      id: "download",
      header: "Download",
      srOnlyHeader: true,
      align: "right",
      width: "8.75rem",
      cell: (row) => (
        <DownloadButton href={`/reports/${row.month}`} name={`the ${formatMonth(row.month)} report`} downloading={downloading} onDownload={download} />
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <Panel
          id="create-report"
          title="Create a report"
          description="A PDF summary of results and work, ready to share with leadership"
          bodyClassName="grid gap-8 py-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(320px,0.9fr)]"
        >
          <div className="flex min-w-0 flex-col gap-5">
            <div className="flex flex-col gap-1.5">
              <span className="text-[13px] font-medium text-ink-body">Report type</span>
              <SegmentedControl
                label="Report type"
                options={[{ value: "kind", label: report.kind === "Monthly report" ? "Monthly" : "Custom period" }]}
                value="kind"
                className="self-start"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="text-[13px] font-medium text-ink-body">Report for</span>
              <span className="text-[15px] font-semibold text-ink">{report.title}</span>
              <span className="text-xs text-ink-quiet">{report.period} · change it with the date filter at the top right.</span>
            </div>
            <div className="flex flex-col gap-2">
              <span className="text-[13px] font-medium text-ink-body">Included in the report</span>
              <ul className="grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-2">
                {INCLUDED.map((item) => (
                  <li key={item} className="flex items-center gap-2 text-[13px] text-ink-body">
                    <Check aria-hidden className="size-3.5 shrink-0 text-[#16A34A]" strokeWidth={2.6} />
                    {item}
                  </li>
                ))}
              </ul>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <DownloadButton href={reportHref} name={`the report for ${report.title}`} downloading={downloading} onDownload={download} size="lg" className="px-4" />
              <PeriodLink
                href="/reports/preview"
                className={cn(buttonVariants({ variant: "outline", size: "lg" }), "px-3.5 font-medium text-ink-body")}
              >
                <Eye aria-hidden />
                Preview full report
              </PeriodLink>
              <span className="text-xs text-ink-quiet">PDF · about {REPORT_PAGES} pages</span>
            </div>
          </div>

          <div className="flex min-w-0 flex-col gap-2">
            <span className="text-xs font-semibold uppercase tracking-[0.04em] text-ink-quiet">Preview</span>
            <div
              role="img"
              aria-label={`Preview of the report for ${report.title}`}
              className="flex flex-col gap-3.5 rounded-lg border border-input bg-card p-6 shadow-[0_8px_24px_#1118270F]"
            >
              <Image src="/rla-logo.svg" alt="" width={120} height={24} className="h-auto w-[120px]" />
              <div className="flex flex-col gap-0.5">
                <span className="text-[17px] font-bold text-ink">{report.kind}</span>
                <span className="text-[11px] text-ink-quiet">{report.title} · SEO report</span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <PreviewTile label="Organic clicks" value={report.preview.organicClicks} />
                <PreviewTile label="Sessions" value={report.preview.sessions} />
                <PreviewTile label="Leads" value={report.preview.leads} />
              </div>
              <SkeletonLines title="Search performance" widths={["92%", "78%", "85%"]} />
              <SkeletonLines title="Work completed" widths={["70%", "60%"]} />
            </div>
          </div>
        </Panel>

      <Panel
        id="reports"
        title="Recent reports"
        actions={<span className="text-[13px] text-ink-quiet">Reports created before, ready to download again</span>}
        flush
      >
        <DataTable
          bare
          caption="Recent reports"
          columns={columns}
          rows={sorted}
          getRowId={(row) => row.month}
          pageSize={12}
        />
      </Panel>
    </div>
  );
}
