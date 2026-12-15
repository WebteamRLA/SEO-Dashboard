import { Landmark } from "lucide-react";
import { ColumnChart } from "@/components/charts/column-chart";
import { EmptyState } from "@/components/data/empty-state";
import { MetricCard, MetricGrid } from "@/components/data/metric-card";
import { Panel } from "@/components/data/panel";
import { StatusBadge } from "@/components/data/status-badge";
import type { QuickBooksRevenue } from "@/lib/data/quickbooks";
import { formatDate, formatDateTime, formatMoney, formatMonthShort } from "@/lib/format";
import type { TrafficSegment } from "@/lib/traffic-segment";
import { cn } from "@/lib/utils";
import { OrganicLeads } from "./organic-leads";
import { DisconnectQuickBooks, QuickBooksOutcome } from "./quickbooks-controls";

function change(current: number, previous: number): { text: string; tone: string } {
  if (previous === 0) return current > 0 ? { text: "New this period", tone: "text-tone-good-fg" } : { text: "Nothing in either period", tone: "text-ink-quiet" };
  const percent = Math.round(((current - previous) / previous) * 100);
  if (percent === 0) return { text: "Same as the period before", tone: "text-ink-quiet" };
  return { text: `${percent > 0 ? "▲" : "▼"} ${Math.abs(percent)}% vs. the period before`, tone: percent > 0 ? "text-tone-good-fg" : "text-tone-critical-fg" };
}

const CONNECT_HREF = "/api/quickbooks/connect";

function ConnectButton({ label = "Connect QuickBooks" }: { label?: string }) {
  return (
    // A plain link: the browser leaves for Intuit and comes back.
    <a
      href={CONNECT_HREF}
      className="inline-flex h-9 items-center gap-2 rounded-lg bg-[#2CA01C] px-4 text-sm font-semibold text-white hover:bg-[#248a17] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      <Landmark aria-hidden className="size-4" />
      {label}
    </a>
  );
}

/**
 * Revenue from QuickBooks Online: money received (payments and sales receipts,
 * by the date received) in the topbar period, what is still owed, the last 12
 * months, top customers and revenue by the lead source each customer came from.
 */
export function QuickBooksView({
  data,
  periodText,
  segment = "all",
}: {
  data: QuickBooksRevenue;
  periodText: string;
  /** Which clients count: all, or only those whose lead found RLA through a search engine or an AI tool. */
  segment?: TrafficSegment;
}) {
  if (data.status === "not-configured") {
    return (
      <Panel>
        <EmptyState
          icon={Landmark}
          title="QuickBooks is not set up"
          description="Add QUICKBOOKS_CLIENT_ID and QUICKBOOKS_CLIENT_SECRET from the Intuit app to the dashboard's settings, then connect QuickBooks here."
        />
      </Panel>
    );
  }

  if (data.status === "not-connected") {
    return (
      <>
        <QuickBooksOutcome />
        <Panel>
          <EmptyState
            icon={Landmark}
            title="Connect QuickBooks to see revenue"
            description="Revenue comes from QuickBooks Online: money received from clients, what is still owed, and which lead sources bring paying clients. The dashboard only reads; it never changes your books."
            action={data.canConnect ? <ConnectButton /> : <span className="text-[13px] text-ink-quiet">An admin needs to connect QuickBooks.</span>}
          />
        </Panel>
      </>
    );
  }

  const { connection } = data;
  const connectionBar = (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3">
      <span className="flex flex-wrap items-center gap-2 text-[13px] text-ink-body">
        <Landmark aria-hidden className="size-4 text-[#2CA01C]" />
        <b className="font-semibold text-ink">QuickBooks{connection.companyName ? ` · ${connection.companyName}` : ""}</b>
        {connection.environment === "sandbox" ? <StatusBadge tone="warning" label="Sandbox (test company)" variant="tag" /> : null}
        <span className="text-ink-quiet">
          Connected by {connection.connectedBy} on {formatDate(connection.connectedAt)}
          {data.status === "ok" ? ` · read ${formatDateTime(data.fetchedAt)}` : ""}
        </span>
      </span>
      {data.canConnect ? <DisconnectQuickBooks /> : null}
    </div>
  );

  if (data.status === "error") {
    return (
      <>
        <QuickBooksOutcome />
        {connectionBar}
        <Panel>
          <EmptyState
            icon={Landmark}
            title="QuickBooks could not be read"
            description={data.message}
            action={data.canConnect ? <ConnectButton label="Connect QuickBooks again" /> : undefined}
          />
        </Panel>
      </>
    );
  }

  const { summary } = data;
  const money = (value: number) => formatMoney(value, data.currency);
  const received = change(summary.received, summary.previousReceived);
  const maxSource = Math.max(1, ...summary.bySource.map((row) => row.amount));
  const topCustomers = summary.customers.filter((row) => row.total > 0).slice(0, 12);

  return (
    <>
      <QuickBooksOutcome />
      {connectionBar}

      {segment === "organic" ? (
        <p className="rounded-xl border border-border bg-surface-subtle px-4 py-3 text-[13px] text-ink-body">
          Showing only clients who found us through <b className="font-semibold text-ink">search engines or AI tools</b>, by their lead’s “How
          did you find us?” answer or its Organic tag in Teamwork. Each lead is matched to a QuickBooks client by email, then by company or
          contact name.
        </p>
      ) : null}

      <MetricGrid>
        <MetricCard tone="green" label="Money received" value={money(summary.received)} detail={<span className={received.tone}>{received.text}</span>} />
        <MetricCard tone="blue" label="Paying clients" value={summary.payingCustomers.toLocaleString("en-US")} detail="Paid something in this period" />
        <MetricCard tone="amber" label="Still owed" value={money(summary.outstanding)} detail="Open balance on all invoices" />
        <MetricCard
          label="Overdue"
          value={money(summary.overdue)}
          detail={summary.overdueCount > 0 ? `${summary.overdueCount} invoice${summary.overdueCount === 1 ? "" : "s"} past due` : "Nothing past due"}
        />
      </MetricGrid>

      <Panel title="Money received by month" description="Payments and sales receipts, by the date received · last 12 months">
        <ColumnChart
          height={180}
          label="Money received by month"
          formatValue={money}
          data={summary.months.map((row) => ({ label: formatMonthShort(row.month), value: row.amount }))}
        />
      </Panel>

      {data.leads ? <OrganicLeads rows={data.leads} currency={data.currency} periodText={periodText} /> : null}

      <div className={cn("grid grid-cols-1 items-start gap-4", data.leads ? "" : "min-[1100px]:grid-cols-2")}>
        {data.leads ? null : (
          <Panel title="Revenue by lead source" description={`Clients matched to a lead by email, then company name · ${periodText}`}>
            {summary.bySource.length === 0 ? (
              <p className="py-2 text-[13px] text-ink-quiet">No money received in this period.</p>
            ) : (
              <ul className="flex flex-col gap-3">
                {summary.bySource.map((row) => (
                  <li key={row.source} className="grid grid-cols-[minmax(0,140px)_minmax(0,1fr)_auto] items-center gap-3">
                    <span className="truncate text-[13px] text-ink-body">{row.source}</span>
                    <span className="h-2 overflow-hidden rounded-full bg-bar-track">
                      <span
                        className={cn("block h-full rounded-full", row.source === "Not matched" ? "bg-bar-muted" : "bg-bar")}
                        style={{ width: `${Math.round((row.amount / maxSource) * 100)}%` }}
                      />
                    </span>
                    <b className="min-w-16 text-right text-[13px] font-semibold tabular-nums">{money(row.amount)}</b>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        )}

        <Panel flush title="Top clients" description={`By money received in this period · total since ${formatDate(data.since)}`}>
          {topCustomers.length === 0 ? (
            <p className="px-5 py-4 text-[13px] text-ink-quiet">No payments recorded yet.</p>
          ) : (
            <div className="scroll-thin overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="border-b border-line bg-surface-subtle text-xs text-ink-quiet">
                    <th scope="col" className="px-5 py-2.5 text-left font-medium">Client</th>
                    <th scope="col" className="px-3 py-2.5 text-left font-medium">Lead source</th>
                    <th scope="col" className="px-3 py-2.5 text-right font-medium">This period</th>
                    <th scope="col" className="px-5 py-2.5 text-right font-medium">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {topCustomers.map((row) => (
                    <tr key={row.id} className="border-b border-line-soft last:border-0">
                      <th scope="row" className="max-w-[220px] truncate px-5 py-3 text-left font-medium text-ink">
                        {row.name}
                      </th>
                      <td className="px-3 py-3 text-ink-body">{row.source ?? <span className="text-ink-quiet">Not matched</span>}</td>
                      <td className={cn("px-3 py-3 text-right tabular-nums", row.period > 0 ? "font-semibold text-ink" : "text-ink-quiet")}>{money(row.period)}</td>
                      <td className="px-5 py-3 text-right tabular-nums">{money(row.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
    </>
  );
}
