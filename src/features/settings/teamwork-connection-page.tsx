import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Panel } from "@/components/data/panel";
import { StatusBadge } from "@/components/data/status-badge";
import {
  DisconnectTeamwork,
  SwitchTeamworkToServer,
  TeamworkConnectForm,
  TeamworkProjectChooser,
} from "@/features/settings/teamwork-connection-controls";
import type { TeamworkSettings } from "@/lib/data/teamwork-connection";
import type { TeamworkProject } from "@/lib/domain/teamwork-site";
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
const host = (url: string) => url.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
const project = (chosen: TeamworkProject | null) => (chosen ? `${chosen.name} (${chosen.id})` : "Not chosen yet");

/** Settings › Integrations › Teamwork: connect a Teamwork site with an API key, choose its projects, or disconnect. */
export function TeamworkConnectionPage({ settings }: { settings: TeamworkSettings }) {
  const { canManage, server, connection, projects } = settings;
  const account = connection?.mode === "account" ? connection : null;
  const off = connection?.mode === "off" ? connection : null;
  const ready = Boolean(account?.seoProject && account.pipelineProject);

  const rows: [string, ReactNode][] = account
    ? [
        ["Status", ready ? badge("good", "Connected") : badge("warning", "Choose projects")],
        ["Teamwork site", host(account.baseUrl)],
        ["API key of", account.person ?? "Unknown person"],
        ["SEO project", project(account.seoProject)],
        ["Pipeline project", project(account.pipelineProject)],
        ["Connected", `${formatDate(account.connectedAt)} by ${account.connectedBy}`],
      ]
    : off
      ? [
          ["Status", badge("neutral", "Disconnected")],
          ["Disconnected", `${formatDate(off.changedAt)} by ${off.changedBy}`],
        ]
      : server
        ? [
            ["Status", badge("good", "Connected")],
            ["Connected with", "The API key in the server settings"],
            ["Teamwork site", host(server.baseUrl)],
            ["SEO project", server.seoProjectId],
            ["Pipeline project", server.pipelineProjectId],
          ]
        : [["Status", badge("neutral", "Not connected")]];

  return (
    <div className="flex flex-col gap-6">
      <Link href="/settings/integrations" className="flex w-fit items-center gap-1.5 text-[13px] text-ink-quiet hover:text-ink">
        <ArrowLeft className="size-3.5" aria-hidden />
        Integration
      </Link>

      <Panel id="teamwork-connection" title="Teamwork" description="Where the Work tracker gets its SEO tasks and where leads get a Pipeline card.">
        <div className="flex flex-col gap-5">
          <Rows rows={rows} />
          {canManage ? (
            (server && connection) || (!off && (account || server)) ? (
              <div className="flex flex-wrap items-center gap-2">
                {server && connection ? <SwitchTeamworkToServer /> : null}
                {!off && (account || server) ? <DisconnectTeamwork variant="destructive" size="default" /> : null}
              </div>
            ) : null
          ) : (
            <p className="text-[13px] text-ink-quiet">Only admins can connect, change or disconnect Teamwork.</p>
          )}
        </div>
      </Panel>

      {canManage ? (
        <Panel
          id="teamwork-account"
          title={account || server ? "Connect another Teamwork account" : "Connect a Teamwork account"}
          description="Use the API key of a Teamwork user who can see the SEO and Pipeline projects."
        >
          <div className="flex flex-col gap-5">
            <TeamworkConnectForm site={host(account?.baseUrl ?? server?.baseUrl ?? "")} reconnect={Boolean(account || server)} />
            <ul className="flex list-disc flex-col gap-1.5 pl-5 text-[13px] leading-6 text-ink-body">
              <li>
                <strong className="font-medium text-ink">Finding the API key:</strong> in Teamwork, open your profile picture › Edit my details › API &amp; Mobile, then show and copy the API token.
              </li>
              <li>
                <strong className="font-medium text-ink">What is checked:</strong> the key is tried with Teamwork first and is only saved, encrypted, when Teamwork accepts it. The dashboard acts as that user.
              </li>
              <li>
                <strong className="font-medium text-ink">Another Teamwork site:</strong> leads already linked to cards on the old site keep those links, but their cards can no longer be moved from the dashboard.
              </li>
              <li>
                <strong className="font-medium text-ink">Board moves back to the dashboard</strong> still need the webhook set up with TEAMWORK_WEBHOOK_TOKEN in the server settings.
              </li>
              <li>
                <strong className="font-medium text-ink">Disconnect:</strong> the key saved here is deleted from the dashboard. To cancel the key itself, reset it in Teamwork.
              </li>
            </ul>
          </div>
        </Panel>
      ) : null}

      {canManage && account ? (
        <Panel id="teamwork-projects" title="Projects" description={`The projects on ${host(account.baseUrl)} the dashboard reads and writes.`}>
          {projects?.status === "error" ? (
            <p className="rounded-lg bg-tone-warning-bg px-4 py-3 text-[13px] text-ink-body">{projects.message}</p>
          ) : projects && projects.list.length > 0 ? (
            <TeamworkProjectChooser
              projects={projects.list}
              seo={account.seoProject?.id ?? null}
              pipeline={account.pipelineProject?.id ?? null}
            />
          ) : (
            <p className="text-[13px] text-ink-quiet">This Teamwork user can see no projects. Connect another account.</p>
          )}
        </Panel>
      ) : null}
    </div>
  );
}
