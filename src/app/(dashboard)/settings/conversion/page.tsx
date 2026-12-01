import type { Metadata } from "next";
import { Panel } from "@/components/data/panel";
import { SourceIssueCard } from "@/features/traffic/source-issue-card";
import { KeyEventSettings } from "@/features/settings/key-event-settings";
import { getToday } from "@/lib/data/calendar";
import { getKeyEventSettings } from "@/lib/data/key-events";
import { formatRange } from "@/lib/date-range";

export const metadata: Metadata = { title: "Conversion settings" };

export default async function ConversionSettingsPage() {
  const { events, choice, ga4KeyEvents, canEdit, lookback } = await getKeyEventSettings(await getToday());
  if (events.status !== "ok") return <SourceIssueCard title="Google Analytics 4" source={events} />;
  return (
    <Panel
      id="key-events"
      title="Key events"
      description={`Every event the website sent to Google Analytics (${formatRange(lookback)}). Switch on the ones that count as conversions; the Conversion page shows them. GA4 itself is not changed.`}
      flush
    >
      <KeyEventSettings
        events={events.data.events}
        initialChosen={choice.chosen}
        custom={choice.custom}
        ga4KeyEvents={ga4KeyEvents}
        canEdit={canEdit}
      />
    </Panel>
  );
}
