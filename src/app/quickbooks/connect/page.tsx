import type { Metadata } from "next";
import Link from "next/link";
import {
  ConnectionDetails,
  ConnectToQuickBooksButton,
  Notice,
  QuickBooksPageShell,
  SignInPanel,
  WhatIsShared,
} from "@/features/quickbooks/connection-page";
import { getQuickBooksStatus } from "@/lib/data/quickbooks";
import { getSessionUser } from "@/server/auth/session";

export const metadata: Metadata = { title: "Connect QuickBooks" };

const linkClass = "font-medium text-primary underline underline-offset-2";

/**
 * Intuit's Connect / Launch URL. Admins connect or reconnect a QuickBooks
 * Online company through OAuth 2.0 (/api/quickbooks/connect, which checks the
 * role again); everyone else is told who can.
 */
export default async function QuickBooksConnectPage() {
  const user = await getSessionUser();

  if (!user) {
    return (
      <QuickBooksPageShell title="Connect QuickBooks" lead="Bring revenue from QuickBooks Online into the RLA SEO Dashboard.">
        <SignInPanel callbackURL="/quickbooks/connect">
          <p>Sign in with the Google account your team invited. A dashboard admin can then connect QuickBooks Online.</p>
        </SignInPanel>
        <WhatIsShared />
      </QuickBooksPageShell>
    );
  }

  const status = await getQuickBooksStatus();

  if (!status.configured) {
    return (
      <QuickBooksPageShell title="Connect QuickBooks" lead="Bring revenue from QuickBooks Online into the dashboard.">
        <Notice tone="warning">QuickBooks isn&rsquo;t set up on this server yet: the Intuit app keys are missing from its settings.</Notice>
      </QuickBooksPageShell>
    );
  }

  const adminOnly = <p className="text-center text-[13px] text-ink-quiet">Only dashboard admins can connect QuickBooks. Ask an admin to do it.</p>;

  if (!status.connection) {
    return (
      <QuickBooksPageShell title="Connect QuickBooks" lead="QuickBooks Online is not connected. Revenue on the dashboard comes from your books once it is.">
        <WhatIsShared />
        {status.canManage ? (
          <div className="flex flex-col gap-2">
            <ConnectToQuickBooksButton />
            <p className="text-center text-xs text-ink-quiet">You&rsquo;ll approve access on Intuit&rsquo;s site, then come back here.</p>
          </div>
        ) : (
          adminOnly
        )}
      </QuickBooksPageShell>
    );
  }

  const rejected = status.access === "rejected";
  return (
    <QuickBooksPageShell
      title={rejected ? "Reconnect QuickBooks" : "QuickBooks is connected"}
      lead={
        rejected
          ? "Intuit no longer accepts the saved connection, so the dashboard can't read your books."
          : "The dashboard reads revenue from this QuickBooks Online company."
      }
    >
      <ConnectionDetails status={status} />
      {rejected ? (
        <Notice tone="warning">
          It was disconnected inside QuickBooks, or it went unused long enough to expire. Connect again to restore revenue reporting.
        </Notice>
      ) : status.access === "unreachable" ? (
        <Notice tone="warning">Intuit could not be reached to confirm the connection just now. Try again in a few minutes.</Notice>
      ) : null}
      {status.canManage ? (
        <div className="flex flex-col gap-3">
          <ConnectToQuickBooksButton label={rejected ? "Connect to QuickBooks again" : "Reconnect QuickBooks"} />
          <p className="text-center text-xs leading-5 text-ink-quiet">
            Reconnecting replaces the saved connection. To remove it instead, go to the{" "}
            <Link href="/quickbooks/disconnect" className={linkClass}>
              disconnect page
            </Link>
            .
          </p>
        </div>
      ) : (
        adminOnly
      )}
      <p className="text-center text-[13px]">
        <Link href="/revenue" className={linkClass}>
          Go to Revenue
        </Link>
      </p>
    </QuickBooksPageShell>
  );
}
