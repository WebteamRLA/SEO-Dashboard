import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { Landmark, Lock } from "lucide-react";
import { StatusBadge } from "@/components/data/status-badge";
import { GoogleSignInButton } from "@/features/auth/google-sign-in-button";
import { QuickBooksOutcome } from "@/features/revenue/quickbooks-controls";
import type { QuickBooksStatus } from "@/lib/data/quickbooks";
import { formatDate } from "@/lib/format";

/**
 * The /quickbooks/connect and /quickbooks/disconnect pages. They sit outside
 * the dashboard shell so that Intuit can send someone here (for example
 * after they disconnect the app inside QuickBooks) without a login wall.
 * Anyone sees a general explanation; only signed-in users see the
 * connection, and only admins can change it (the routes and the server
 * action check this again).
 */

export function QuickBooksPageShell({ title, lead, children }: { title: string; lead: ReactNode; children: ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col items-center bg-surface-subtle px-4 py-10 sm:justify-center sm:px-6">
      <Suspense>
        <QuickBooksOutcome />
      </Suspense>
      <div className="flex w-full max-w-[520px] flex-col items-center gap-7">
        <Link href="/login" className="flex flex-col items-center gap-1.5 rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/rla-logo.svg" alt="Right Left Agency" width={220} height={22} className="block h-auto w-[200px] sm:w-[220px]" />
          <span className="pl-[26px] text-xs tracking-[0.08em] text-[#556cce] uppercase">SEO Dashboard</span>
        </Link>

        <section className="flex w-full flex-col gap-5 rounded-2xl border border-border bg-card p-6 shadow-[0_1px_2px_#1118270a,0_12px_32px_#1118270a] sm:p-8">
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#e9f6e7] text-[#2CA01C]" aria-hidden>
              <Landmark className="size-5" />
            </span>
            <div className="flex min-w-0 flex-col gap-1">
              <h1 className="text-xl leading-tight font-semibold tracking-tight text-ink sm:text-2xl">{title}</h1>
              <div className="text-sm leading-6 text-ink-quiet">{lead}</div>
            </div>
          </div>
          {children}
        </section>

        <nav aria-label="More" className="flex flex-wrap justify-center gap-x-5 gap-y-1 text-xs text-ink-quiet">
          <Link href="/overview" className="hover:text-ink">Dashboard</Link>
          <Link href="/privacy" className="hover:text-ink">Privacy Policy</Link>
          <Link href="/terms" className="hover:text-ink">End-User License Agreement</Link>
        </nav>
      </div>
    </main>
  );
}

/** Starts Intuit's OAuth flow through the existing route and comes back to /quickbooks/connect. */
export function ConnectToQuickBooksButton({ label = "Connect to QuickBooks" }: { label?: string }) {
  return (
    // A plain link: the browser leaves for Intuit and comes back.
    <a
      href="/api/quickbooks/connect?return=connect"
      className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#2CA01C] px-5 text-[15px] font-semibold text-white transition-colors hover:bg-[#248a17] focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      <Landmark aria-hidden className="size-4" />
      {label}
    </a>
  );
}

export function SignInPanel({ callbackURL, children }: { callbackURL: "/quickbooks/connect" | "/quickbooks/disconnect"; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="text-sm leading-6 text-ink-body [&_p+p]:mt-2">{children}</div>
      <GoogleSignInButton callbackURL={callbackURL} />
      <p className="flex items-center justify-center gap-1.5 text-xs text-ink-quiet">
        <Lock className="size-3.5" aria-hidden />
        Dashboard access is by invitation only
      </p>
    </div>
  );
}

/** A short boxed message. */
export function Notice({ tone = "info", children }: { tone?: "info" | "warning" | "good"; children: ReactNode }) {
  const style = {
    info: "bg-tone-info-bg",
    warning: "bg-tone-warning-bg",
    good: "bg-tone-good-bg",
  }[tone];
  return <div className={`rounded-lg px-4 py-3 text-[13px] leading-6 text-ink-body ${style} [&_p+p]:mt-1.5`}>{children}</div>;
}

const ACCESS_BADGE = {
  active: { tone: "good", label: "Connected" },
  rejected: { tone: "critical", label: "No longer accepted by Intuit" },
  unreachable: { tone: "warning", label: "Could not check with Intuit" },
} as const;

/** What signed-in users may see about the connection: never a token. */
export function ConnectionDetails({ status }: { status: QuickBooksStatus }) {
  const { connection, access } = status;
  if (!connection) return null;
  const badge = ACCESS_BADGE[access ?? "unreachable"];
  const rows: [string, ReactNode][] = [
    ["Company", connection.companyName ?? `QuickBooks company ${connection.realmId}`],
    ["Status", <StatusBadge key="status" tone={badge.tone} label={badge.label} />],
    ["Environment", connection.environment === "sandbox" ? "Sandbox (test company)" : "Production"],
    ["Connected", `${formatDate(connection.connectedAt)} by ${connection.connectedBy}`],
  ];
  // Intuit pushes this date back each time the dashboard refreshes its access.
  if (access === "active") rows.push(["Access valid until", formatDate(connection.refreshExpiresAt)]);
  return (
    <dl className="divide-y divide-border rounded-lg border border-border text-[13px]">
      {rows.map(([term, value]) => (
        <div key={term} className="flex flex-col gap-0.5 px-4 py-2.5 sm:flex-row sm:gap-4">
          <dt className="shrink-0 text-ink-quiet sm:w-[140px]">{term}</dt>
          <dd className="min-w-0 font-medium break-words text-ink">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Plain-language summary of what connecting shares, matching the Privacy Policy. */
export function WhatIsShared() {
  return (
    <ul className="flex list-disc flex-col gap-1.5 pl-5 text-[13px] leading-6 text-ink-body">
      <li>Read-only: the dashboard reads company info, customers, payments, sales receipts, and invoices. It never changes your books.</li>
      <li>Tokens are stored encrypted. Customer, payment, and invoice data is not saved to the dashboard&rsquo;s database.</li>
      <li>
        An admin can disconnect at any time on the <Link href="/quickbooks/disconnect" className="font-medium text-primary underline underline-offset-2">disconnect page</Link>, which revokes access at Intuit.
      </li>
    </ul>
  );
}
