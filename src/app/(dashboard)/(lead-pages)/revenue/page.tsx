import type { Metadata } from "next";
import { PageBody, PageHeader } from "@/components/layout/page-header";
import { QuickBooksView } from "@/features/revenue/quickbooks-view";
import { getToday, resolvePagePeriod } from "@/lib/data/calendar";
import { getQuickBooksRevenue } from "@/lib/data/quickbooks";
import { describePeriod } from "@/lib/date-range";
import { parseTrafficSegment, REVENUE_TRAFFIC_OPTIONS, trafficSegmentLabel } from "@/lib/traffic-segment";

export const metadata: Metadata = { title: "Revenue" };

export default async function RevenuePage({
  searchParams,
}: {
  searchParams: Promise<{
    range?: string | string[];
    from?: string | string[];
    to?: string | string[];
    month?: string | string[];
    traffic?: string | string[];
  }>;
}) {
  const params = await searchParams;
  const period = await resolvePagePeriod(params);
  const segment = parseTrafficSegment(params.traffic, REVENUE_TRAFFIC_OPTIONS);
  const today = await getToday();
  const periodText = describePeriod(period);
  const quickBooks = await getQuickBooksRevenue(period.range, today, segment);
  const connected = quickBooks.status === "ok" || quickBooks.status === "error";

  return (
    <PageBody>
      <PageHeader
        title="Revenue"
        description={
          connected
            ? `Money received, from QuickBooks · ${trafficSegmentLabel(segment, REVENUE_TRAFFIC_OPTIONS)} · ${periodText}`
            : "Revenue comes from QuickBooks Online once it is connected."
        }
      />
      <QuickBooksView data={quickBooks} periodText={periodText} segment={segment} />
    </PageBody>
  );
}
