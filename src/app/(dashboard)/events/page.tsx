import type { Metadata } from "next";
import { PageBody, PageHeader } from "@/components/layout/page-header";
import { EventsView } from "@/features/events/events-view";
import { getToday, resolvePagePeriod } from "@/lib/data/calendar";
import { getEvents } from "@/lib/data/google";
import { describePeriod } from "@/lib/date-range";

export const metadata: Metadata = { title: "Events" };

export default async function EventsPage({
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
  const { window, events } = await getEvents(period.range, today);

  return (
    <PageBody>
      <PageHeader title="Events" description={`What visitors did on the site · Live from GA4 · ${describePeriod(period)}`} />
      <EventsView range={period.range} window={window} events={events} />
    </PageBody>
  );
}
