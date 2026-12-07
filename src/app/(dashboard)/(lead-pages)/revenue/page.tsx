import type { Metadata } from "next";
import { PageBody, PageHeader } from "@/components/layout/page-header";
import { QuickBooksView } from "@/features/revenue/quickbooks-view";
import { getToday, resolvePagePeriod } from "@/lib/data/calendar";
import { getQuickBooksRevenue } from "@/lib/data/quickbooks";
import { describePeriod } from "@/lib/date-range";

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
  const today = await getToday();
  const periodText = describePeriod(period);
  const quickBooks = await getQuickBooksRevenue(period.range, today);
  const connected = quickBooks.status === "ok" || quickBooks.status === "error";

  return (
    <PageBody>
      <PageHeader
        title="Revenue"
        description={connected ? `Money received, from QuickBooks · ${periodText}` : "Revenue comes from QuickBooks Online once it is connected."}
      />
      <QuickBooksView data={quickBooks} periodText={periodText} />
    </PageBody>
  );
}
