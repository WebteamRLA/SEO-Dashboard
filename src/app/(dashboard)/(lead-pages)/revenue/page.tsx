import type { Metadata } from "next";
import { PreviewNotice } from "@/components/data/preview-notice";
import { PageBody, PageHeader } from "@/components/layout/page-header";
import { QuickBooksView } from "@/features/revenue/quickbooks-view";
import { RevenueView } from "@/features/revenue/revenue-view";
import { getAvailableMonths, getToday, resolvePagePeriod } from "@/lib/data/calendar";
import { getQuickBooksRevenue } from "@/lib/data/quickbooks";
import { describePeriod } from "@/lib/date-range";
import { toMonthKey } from "@/lib/month";

export const metadata: Metadata = { title: "Revenue" };

export default async function RevenuePage({
  searchParams,
}: {
  searchParams: Promise<{
    range?: string | string[];
    from?: string | string[];
    to?: string | string[];
    month?: string | string[];
  }>;
}) {
  const period = await resolvePagePeriod(await searchParams);
  const [months, today] = await Promise.all([getAvailableMonths(), getToday()]);
  const periodText = describePeriod(period);
  const quickBooks = await getQuickBooksRevenue(period.range, today);
  const connected = quickBooks.status === "ok" || quickBooks.status === "error";

  return (
    <PageBody>
      <PageHeader
        title="Revenue"
        description={connected ? `Money received, from QuickBooks · ${periodText}` : `Won deals from the lead pipeline. ${periodText}`}
        phase="P3"
      />
      <QuickBooksView data={quickBooks} periodText={periodText} />
      {connected ? null : (
        <>
          <PreviewNotice phase="P3" />
          <RevenueView range={period.range} periodText={periodText} months={months.filter((key) => key !== toMonthKey(today))} />
        </>
      )}
    </PageBody>
  );
}
