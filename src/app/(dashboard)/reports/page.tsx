import type { Metadata } from "next";
import { PageBody, PageHeader } from "@/components/layout/page-header";
import { ReportList } from "@/features/reports/report-list";
import { getToday, resolvePagePeriod } from "@/lib/data/calendar";
import { getReportList, getReportPreview } from "@/lib/data/reports";
import { describePeriod, formatRange } from "@/lib/date-range";
import { formatMonth } from "@/lib/format";
import { isReportableMonth, reportMonthsInRange, wholeMonthOf } from "@/server/reports/assemble";

export const metadata: Metadata = { title: "Monthly Reports" };

export default async function MonthlyReportsPage({
  searchParams,
}: {
  searchParams: Promise<{
    range?: string | string[];
    from?: string | string[];
    to?: string | string[];
    month?: string | string[];
  }>;
}) {
  const [period, today] = await Promise.all([searchParams.then(resolvePagePeriod), getToday()]);
  const [rows, preview] = await Promise.all([getReportList(today), getReportPreview(period)]);
  // "Create a report" covers exactly the topbar period. One whole, finished month is that month's report.
  const month = wholeMonthOf(period.range);
  const monthly = month !== null && isReportableMonth(month, today);
  // Recent reports: the months the period touches, or every month when it touches none yet.
  const { overlapping } = reportMonthsInRange(
    rows.map((row) => row.month),
    period.range,
  );

  return (
    <PageBody>
      <PageHeader
        title="Monthly Reports"
        description={`Reports on search, traffic, enquiries, leads, work and strategy progress · ${describePeriod(period)}`}
      />
      <ReportList
        rows={overlapping.length ? rows.filter((row) => overlapping.includes(row.month)) : rows}
        report={{
          kind: monthly ? "Monthly report" : "SEO report",
          title: monthly && month ? formatMonth(month) : formatRange(period.range),
          period: describePeriod(period),
          preview,
        }}
      />
      <p className="text-xs text-ink-quiet">
        A report for one whole month keeps its notes and can be finalised. Any other period shows live figures. Search Console data starts in January
        2026.
      </p>
    </PageBody>
  );
}
