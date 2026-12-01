"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { DataTable, type Column } from "@/components/data/data-table";
import { StatusBadge } from "@/components/data/status-badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { formatNumber } from "@/lib/format";
import { AUTOMATIC_EVENTS, eventLabel, isAdsCopy, type SiteEvent } from "@/server/google/events";
import { saveKeyEvents } from "@/server/conversion/actions";
import { ToolbarTextButton } from "@/features/leads/lead-ui";

interface Row {
  name: string;
  count: number;
  /** GA4 marks it as a key event itself. */
  inGa4: boolean;
}

/**
 * Settings › Conversion: every event the site sends, with a switch to count it
 * as a key event on the Conversion page. Saved for everyone; GA4 is untouched.
 */
export function KeyEventSettings({
  events,
  initialChosen,
  custom,
  ga4KeyEvents,
  canEdit,
}: {
  events: SiteEvent[];
  initialChosen: string[];
  custom: boolean;
  ga4KeyEvents: string[];
  canEdit: boolean;
}) {
  const router = useRouter();
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set(initialChosen));
  const [showAutomatic, setShowAutomatic] = useState(false);
  const [saving, startSaving] = useTransition();

  const inGa4 = useMemo(() => new Set(ga4KeyEvents), [ga4KeyEvents]);
  const rows = useMemo<Row[]>(() => {
    const seen = new Set(events.map((event) => event.name));
    // A saved key event the site has not sent lately still shows, so it can be switched off.
    const missing = initialChosen.filter((name) => !seen.has(name)).map((name) => ({ name, count: 0, inGa4: false }));
    return [...events.map((event) => ({ name: event.name, count: event.current.count, inGa4: inGa4.has(event.name) })), ...missing];
  }, [events, initialChosen, inGa4]);
  const automaticCount = rows.filter((row) => AUTOMATIC_EVENTS.has(row.name)).length;
  const visible = rows.filter((row) => showAutomatic || !AUTOMATIC_EVENTS.has(row.name) || chosen.has(row.name));

  const dirty = chosen.size !== initialChosen.length || initialChosen.some((name) => !chosen.has(name));

  function toggle(name: string, on: boolean) {
    setChosen((current) => {
      const next = new Set(current);
      if (on) next.add(name);
      else next.delete(name);
      return next;
    });
  }

  function save() {
    startSaving(async () => {
      const result = await saveKeyEvents([...chosen]);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(`Key events saved. The Conversion page now counts ${chosen.size === 1 ? "1 event" : `${chosen.size} events`}.`);
      router.refresh();
    });
  }

  const columns: Column<Row>[] = [
    {
      id: "event",
      header: "Event",
      sortValue: (row) => eventLabel(row.name),
      cell: (row) => (
        <div className="flex min-w-[200px] flex-col leading-[1.35]">
          <span className="flex flex-wrap items-center gap-2 font-medium text-ink">
            {eventLabel(row.name)}
            {row.inGa4 && !isAdsCopy(row.name) ? <StatusBadge tone="neutral" label="Key event in GA4" variant="tag" /> : null}
            {isAdsCopy(row.name) ? <StatusBadge tone="neutral" label="Google Ads copy" variant="tag" /> : null}
          </span>
          <span className="font-mono text-[11px] text-ink-quiet">{row.name}</span>
        </div>
      ),
    },
    {
      id: "count",
      header: "Times (last 90 days)",
      align: "right",
      sortValue: (row) => row.count,
      cell: (row) => <span className="tabular-nums">{formatNumber(row.count)}</span>,
    },
    {
      id: "key",
      header: "Key event",
      align: "right",
      width: "7rem",
      sortValue: (row) => (chosen.has(row.name) ? 1 : 0),
      cell: (row) => (
        <Switch
          checked={chosen.has(row.name)}
          disabled={!canEdit || saving}
          onCheckedChange={(checked) => toggle(row.name, checked)}
          aria-label={`Count ${eventLabel(row.name)} as a key event`}
        />
      ),
    },
  ];

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3">
        <p className="text-[13px] text-ink-quiet">
          {chosen.size === 0 ? "No key events chosen." : `${chosen.size} key ${chosen.size === 1 ? "event" : "events"} chosen.`}{" "}
          {custom ? "" : "Until you save, GA4's own key events count."}
          {canEdit ? "" : " Only admins and managers can change them."}
        </p>
        <div className="flex items-center gap-3">
          {automaticCount > 0 ? (
            <ToolbarTextButton onClick={() => setShowAutomatic((value) => !value)}>
              {showAutomatic ? `Hide automatic events (${automaticCount})` : `Show automatic events (${automaticCount})`}
            </ToolbarTextButton>
          ) : null}
          {canEdit ? (
            <>
              {dirty ? (
                <Button variant="outline" size="sm" onClick={() => setChosen(new Set(initialChosen))} disabled={saving}>
                  Undo changes
                </Button>
              ) : null}
              <Button size="sm" onClick={save} disabled={!dirty || saving}>
                {saving ? "Saving…" : "Save key events"}
              </Button>
            </>
          ) : null}
        </div>
      </div>
      <DataTable
        bare
        caption="Website events and which count as key events"
        columns={columns}
        rows={visible}
        getRowId={(row) => row.name}
        defaultSort={{ columnId: "count", direction: "desc" }}
        pageSize={50}
        emptyTitle="No events in the last 90 days"
        emptyDescription="Google Analytics has not recorded any events from the website yet."
      />
    </>
  );
}
