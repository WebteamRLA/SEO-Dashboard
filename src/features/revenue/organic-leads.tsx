"use client";

import { useState } from "react";
import { Panel } from "@/components/data/panel";
import { SegmentedControl } from "@/components/data/segmented-control";
import { PeriodLink } from "@/components/layout/period-link";
import type { LeadOutcome, LeadRevenue } from "@/lib/domain/quickbooks";
import { formatDate, formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";

const OUTCOMES: { value: LeadOutcome; label: string; empty: string }[] = [
  { value: "won", label: "Won", empty: "No won organic lead matches a QuickBooks client yet." },
  { value: "open", label: "Still open", empty: "No organic lead is open right now." },
  { value: "lost", label: "Lost", empty: "No organic lead has been lost." },
];

/** Won lists only the won leads that are QuickBooks clients; a won lead with no match is in no tab. */
const inTab = (row: LeadRevenue, tab: LeadOutcome) => row.outcome === tab && (tab !== "won" || row.client !== null);

/** The organic leads by outcome, the QuickBooks client each became (if any) and what that client paid. */
export function OrganicLeads({ rows, currency, periodText }: { rows: LeadRevenue[]; currency: string; periodText: string }) {
  const [outcome, setOutcome] = useState<LeadOutcome>("won");
  const money = (value: number) => formatMoney(value, currency);
  const shown = rows.filter((row) => inTab(row, outcome));
  const matched = shown.filter((row) => row.client !== null).length;
  const matchText = outcome === "won" ? "won and matched to a QuickBooks client" : `${matched} of ${shown.length} matched a QuickBooks client`;

  return (
    <Panel
      flush
      title="Organic leads"
      description={`From search engines and AI tools, all dates · ${matchText} · “This period” is ${periodText}`}
      actions={
        <SegmentedControl
          label="Lead outcome"
          value={outcome}
          onChange={setOutcome}
          options={OUTCOMES.map(({ value, label }) => ({ value, label: `${label} (${rows.filter((row) => inTab(row, value)).length})` }))}
        />
      }
    >
      {shown.length === 0 ? (
        <p className="px-5 py-4 text-[13px] text-ink-quiet">{OUTCOMES.find((entry) => entry.value === outcome)?.empty}</p>
      ) : (
        <div className="scroll-thin overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b border-line bg-surface-subtle text-xs text-ink-quiet">
                <th scope="col" className="px-5 py-2.5 text-left font-medium">Lead</th>
                <th scope="col" className="px-3 py-2.5 text-left font-medium">How they found us</th>
                <th scope="col" className="px-3 py-2.5 text-left font-medium">Stage</th>
                <th scope="col" className="px-3 py-2.5 text-left font-medium">Date added</th>
                <th scope="col" className="px-3 py-2.5 text-left font-medium">QuickBooks client</th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">This period</th>
                <th scope="col" className="px-5 py-2.5 text-right font-medium">Total</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((row) => (
                <tr key={row.leadId} className="border-b border-line-soft last:border-0">
                  <th scope="row" className="max-w-[240px] px-5 py-3 text-left font-medium">
                    <PeriodLink href={`/leads/${row.leadId}`} className="block truncate text-ink hover:underline">
                      {row.name}
                    </PeriodLink>
                    {row.company && row.company !== row.name ? <span className="block truncate text-xs font-normal text-ink-quiet">{row.company}</span> : null}
                  </th>
                  <td className="px-3 py-3 text-ink-body">{row.answer}</td>
                  <td className="px-3 py-3 whitespace-nowrap text-ink-body">{row.stage}</td>
                  <td className="px-3 py-3 whitespace-nowrap text-ink-quiet">{row.submittedAt ? formatDate(row.submittedAt) : "—"}</td>
                  <td className="max-w-[220px] truncate px-3 py-3 text-ink-body">{row.client ? row.client.name : <span className="text-ink-quiet">No match</span>}</td>
                  <td className={cn("px-3 py-3 text-right tabular-nums", row.period > 0 ? "font-semibold text-ink" : "text-ink-quiet")}>
                    {row.client ? money(row.period) : "—"}
                  </td>
                  <td className={cn("px-5 py-3 text-right tabular-nums", row.total > 0 ? "text-ink" : "text-ink-quiet")}>{row.client ? money(row.total) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
