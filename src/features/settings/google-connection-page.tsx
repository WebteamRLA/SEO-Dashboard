import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Panel } from "@/components/data/panel";
import { StatusBadge } from "@/components/data/status-badge";
import { buttonVariants } from "@/components/ui/button";
import {
  DisconnectGoogleSource,
  GoogleConnectionOutcome,
  SwitchToServerSettings,
  TargetChooser,
} from "@/features/settings/google-connection-controls";
import type { GoogleSourceSettings } from "@/lib/data/google-connections";
import { GOOGLE_SOURCES, type GoogleSourceId } from "@/lib/domain/google-sources";
import { formatDate } from "@/lib/format";
import type { StatusTone } from "@/lib/types";

function Rows({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="divide-y divide-border rounded-lg border border-border text-[13px]">
      {rows.map(([term, value]) => (
        <div key={term} className="flex flex-col gap-0.5 px-4 py-2.5 sm:flex-row sm:gap-4">
          <dt className="shrink-0 text-ink-quiet sm:w-[160px]">{term}</dt>
          <dd className="min-w-0 font-medium break-words text-ink">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

const badge = (tone: StatusTone, label: string) => <StatusBadge tone={tone} label={label} />;
const capitalize = (text: string) => `${text[0]!.toUpperCase()}${text.slice(1)}`;

/** Settings › Integrations › Search Console or GA4: connect a Google account, pick what it shows, or disconnect. */
export function GoogleConnectionPage({ source, settings }: { source: GoogleSourceId; settings: GoogleSourceSettings }) {
  const { name, short, target, usedBy } = GOOGLE_SOURCES[source];
  const { canManage, canConnect, serverTarget, connection, targets } = settings;
  const account = connection?.mode === "account" ? connection : null;
  const off = connection?.mode === "off" ? connection : null;
  const Target = capitalize(target.one);

  const rows: [string, ReactNode][] = account
    ? [
        ["Status", account.target ? badge("good", "Connected") : badge("warning", `Choose a ${target.one}`)],
        ["Google account", account.email ?? "Unknown account"],
        [Target, account.target ? (account.targetName && account.targetName !== account.target ? `${account.targetName} (${account.target})` : account.target) : "Not chosen yet"],
        ["Connected", `${formatDate(account.connectedAt)} by ${account.connectedBy}`],
      ]
    : off
      ? [
          ["Status", badge("neutral", "Disconnected")],
          ["Disconnected", `${formatDate(off.changedAt)} by ${off.changedBy}`],
        ]
      : serverTarget
        ? [
            ["Status", badge("good", "Connected")],
            ["Connected with", "The service account in the server settings"],
            [Target, serverTarget],
          ]
        : [["Status", badge("neutral", "Not connected")]];

  return (
    <div className="flex flex-col gap-6">
      <Suspense>
        <GoogleConnectionOutcome source={source} />
      </Suspense>
      <Link href="/settings/integrations" className="flex w-fit items-center gap-1.5 text-[13px] text-ink-quiet hover:text-ink">
        <ArrowLeft className="size-3.5" aria-hidden />
        Integration
      </Link>

      <Panel id={`${source}-connection`} title={name} description={`Where ${usedBy} get their ${short} data.`}>
        <div className="flex flex-col gap-5">
          <Rows rows={rows} />

          {canManage ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                {canConnect ? (
                  // A plain link: the browser leaves for Google and comes back.
                  <a href={`/api/google/${source}/connect`} className={buttonVariants()}>
                    {account ? "Use another Google account" : "Connect a Google account"}
                  </a>
                ) : null}
                {serverTarget && connection ? <SwitchToServerSettings source={source} /> : null}
                {!off && (account || serverTarget) ? <DisconnectGoogleSource source={source} variant="destructive" size="default" /> : null}
              </div>
              {!canConnect ? (
                <p className="text-[13px] text-ink-quiet">
                  To connect a Google account, the Google sign-in keys (GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, BETTER_AUTH_URL) must be set on the server.
                </p>
              ) : null}
              <ul className="flex list-disc flex-col gap-1.5 pl-5 text-[13px] leading-6 text-ink-body">
                <li>
                  <strong className="font-medium text-ink">Connect a Google account:</strong> sign in with any Google account that can see the {target.one} in {short}, then choose the {target.one}. Access is read-only.
                </li>
                {serverTarget ? (
                  <li>
                    <strong className="font-medium text-ink">Use the server&rsquo;s service account:</strong> the agency&rsquo;s own Google login from the server settings, reading {serverTarget}.
                  </li>
                ) : null}
                <li>
                  <strong className="font-medium text-ink">Disconnect:</strong> {usedBy} stop showing {short} data until it is connected again. A connected account&rsquo;s token is deleted and Google is asked to cancel it. Nothing in {short} changes.
                </li>
              </ul>
            </>
          ) : (
            <p className="text-[13px] text-ink-quiet">Only admins can connect, change or disconnect {short}.</p>
          )}
        </div>
      </Panel>

      {account ? (
        <Panel
          id={`${source}-target`}
          title={Target}
          description={`The ${short} ${target.many} ${account.email ?? "this account"} can see. The dashboard shows one.`}
        >
          {targets?.status === "error" ? (
            <p className="rounded-lg bg-tone-warning-bg px-4 py-3 text-[13px] text-ink-body">{targets.message}</p>
          ) : targets && targets.list.length > 0 ? (
            <TargetChooser source={source} targets={targets.list} current={account.target} canEdit={canManage} />
          ) : (
            <p className="text-[13px] text-ink-quiet">
              This Google account has no {short} {target.many}. Use another Google account.
            </p>
          )}
        </Panel>
      ) : null}
    </div>
  );
}
