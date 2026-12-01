import type { Metadata } from "next";
import { PageBody, PageHeader } from "@/components/layout/page-header";
import { ConversionView } from "@/features/conversion/conversion-view";
import { getToday, resolvePagePeriod } from "@/lib/data/calendar";
import { getVisits } from "@/lib/data/google";
import { getSubmissions } from "@/lib/data/submissions";
import { describePeriod } from "@/lib/date-range";
import { conversionFor, waitingLeads } from "@/lib/domain/conversion";

export const metadata: Metadata = { title: "Conversion" };

export default async function ConversionPage({
  searchParams,
}: {
  searchParams: Promise<{
    range?: string | string[];
    from?: string | string[];
    to?: string | string[];
    month?: string | string[];
  }>;
}) {
  const [period, submissions, today] = await Promise.all([resolvePagePeriod(await searchParams), getSubmissions(), getToday()]);
  const { visits } = await getVisits(period.range, today);
  return (
    <PageBody>
      <PageHeader title="Conversion" description={`How website submissions became leads and won deals · ${describePeriod(period)}`} />
      <ConversionView
        data={conversionFor(submissions, period.range)}
        periodText={describePeriod(period)}
        visits={visits.status === "ok" ? { current: visits.data.current.sessions, issue: null } : { current: 0, issue: visits.message }}
        waiting={waitingLeads(submissions, today)}
      />
    </PageBody>
  );
}
