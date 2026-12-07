import type { Metadata } from "next";
import Link from "next/link";
import { DisconnectQuickBooks } from "@/features/revenue/quickbooks-controls";
import { ConnectionDetails, Notice, QuickBooksPageShell, SignInPanel } from "@/features/quickbooks/connection-page";
import { getQuickBooksStatus } from "@/lib/data/quickbooks";
import { getSessionUser } from "@/server/auth/session";

export const metadata: Metadata = { title: "Disconnect QuickBooks" };

const linkClass = "font-medium text-primary underline underline-offset-2";

/**
 * Intuit's Disconnect URL. Intuit sends people here after they disconnect
 * the app inside QuickBooks, so it must make sense without an account.
 * Opening the page never changes anything: removing the connection is a
 * confirmed, admin-only server action that also revokes the tokens at Intuit.
 */
export default async function QuickBooksDisconnectPage() {
  const user = await getSessionUser();

  if (!user) {
    return (
      <QuickBooksPageShell title="QuickBooks connection" lead="Disconnecting QuickBooks Online from the RLA SEO Dashboard.">
        <Notice>
          <p>
            If you just disconnected the RLA SEO Dashboard in QuickBooks, Intuit has cancelled its access and the dashboard can no
            longer read your company&rsquo;s data. You don&rsquo;t need to do anything else.
          </p>
          <p>
            See the <Link href="/privacy" className={linkClass}>Privacy Policy</Link> for what was accessed and how it is handled.
          </p>
        </Notice>
        <SignInPanel callbackURL="/quickbooks/disconnect">
          <p>Dashboard admins: sign in to see the connection status or remove the saved connection.</p>
        </SignInPanel>
      </QuickBooksPageShell>
    );
  }

  const status = await getQuickBooksStatus();
  const adminOnly = <p className="text-center text-[13px] text-ink-quiet">Only dashboard admins can disconnect QuickBooks.</p>;

  if (!status.connection) {
    return (
      <QuickBooksPageShell title="QuickBooks is not connected" lead="The dashboard holds no QuickBooks access and cannot read any books.">
        <Notice tone="good">There is nothing to disconnect. If you disconnected in QuickBooks, Intuit has already cancelled the dashboard&rsquo;s access.</Notice>
        {status.configured && status.canManage ? (
          <p className="text-center text-[13px]">
            <Link href="/quickbooks/connect" className={linkClass}>
              Connect QuickBooks
            </Link>
          </p>
        ) : null}
      </QuickBooksPageShell>
    );
  }

  const rejected = status.access === "rejected";
  return (
    <QuickBooksPageShell
      title={rejected ? "QuickBooks was disconnected" : "Disconnect QuickBooks"}
      lead={
        rejected
          ? "Intuit no longer accepts this connection, so the dashboard can't read your books."
          : "Stop the dashboard from reading this QuickBooks Online company."
      }
    >
      <ConnectionDetails status={status} />
      {rejected ? (
        <Notice tone="warning">
          It was disconnected inside QuickBooks, or it expired. The dashboard still has the saved, now unusable, connection. Remove it
          to delete it from the dashboard&rsquo;s database.
        </Notice>
      ) : (
        <Notice>
          <p>Disconnecting deletes the saved connection and its encrypted tokens, and tells Intuit to revoke them.</p>
          <p>Revenue on the dashboard is empty until an admin connects QuickBooks again. Nothing in QuickBooks itself changes.</p>
        </Notice>
      )}
      {status.access === "unreachable" ? (
        <Notice tone="warning">Intuit could not be reached to check the connection. You can still disconnect.</Notice>
      ) : null}
      {status.canManage ? (
        <DisconnectQuickBooks label={rejected ? "Remove saved connection" : "Disconnect QuickBooks"} size="lg" variant="destructive" className="h-11 w-full text-[15px]" />
      ) : (
        adminOnly
      )}
    </QuickBooksPageShell>
  );
}
