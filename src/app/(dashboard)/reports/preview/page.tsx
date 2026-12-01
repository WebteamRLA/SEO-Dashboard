import type { Metadata } from "next";
import { PageBody, PageHeader } from "@/components/layout/page-header";
import { ReportView } from "@/features/reports/report-view";
import { getToday, resolvePagePeriod } from "@/lib/data/calendar";
import { getMonthlyReport, getPeriodReport } from "@/lib/data/reports";
import { describePeriod } from "@/lib/date-range";
import { isReportableMonth, wholeMonthOf } from "@/server/reports/assemble";

export const metadata: Metadata = { title: "Report preview" };

/**
 * The full report for the period picked in the topbar. Exactly one complete
 * month opens that month's report, with its notes and final status; any other
 * period gets a live report over those dates.
 */
export default async function ReportPreviewPage({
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
  const month = wholeMonthOf(period.range);
  const view = month && isReportableMonth(month, today) ? await getMonthlyReport(month) : await getPeriodReport(period);

  return (
    <PageBody>
      <PageHeader title="Report preview" description={`Right Left Agency · SEO and website performance · ${describePeriod(period)}`} />
      <ReportView view={view} />
    </PageBody>
  );
}
