import type { Metadata } from "next";
import { PageBody, PageHeader } from "@/components/layout/page-header";
import { AiVisibilityView } from "@/features/ai-visibility/ai-visibility-view";
import { CheckStatus } from "@/features/ai-visibility/check-status";
import { RunCheckButton } from "@/features/ai-visibility/run-check-button";
import { getAiVisibility } from "@/lib/data/ai-visibility";
import { getToday, resolvePagePeriod } from "@/lib/data/calendar";
import { getAiVisits } from "@/lib/data/google";
import { describePeriod, formatRange } from "@/lib/date-range";

export const metadata: Metadata = { title: "AI visibility" };

/** "Run check now" asks five AI tools one question each after responding; it takes up to two minutes. */
export const maxDuration = 300;

export default async function AiVisibilityPage({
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
  const [data, { visits }] = await Promise.all([getAiVisibility(period.range, today), getAiVisits(period.range, today)]);

  return (
    <PageBody>
      <PageHeader
        title="AI visibility"
        description={`Whether ChatGPT, Perplexity, Claude, Gemini and Google AI recommend the agency · Weekly check through DataForSEO, visits from GA4 · ${describePeriod(period)}`}
        actions={
          data.canRun ? (
            <RunCheckButton running={data.running} lastFinishedAt={data.lastFinishedAt} charge={data.charge} disabled={!data.connected} />
          ) : null
        }
      />
      <AiVisibilityView data={data} visits={visits} rangeLabel={formatRange(period.range)} setupNotice={<CheckStatus data={data} />} />
    </PageBody>
  );
}
