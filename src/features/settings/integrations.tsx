import Link from "next/link";
import { CircleDollarSign, FileInput, Mail, Search, SquareCheck, type LucideIcon } from "lucide-react";
import { Panel } from "@/components/data/panel";
import { StatusBadge } from "@/components/data/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DisconnectGoogleSource } from "@/features/settings/google-connection-controls";
import { DisconnectTeamwork } from "@/features/settings/teamwork-connection-controls";
import { DisconnectForms } from "@/features/settings/forms-connection-controls";
import type { DataSource, IntegrationAction, IntegrationState, ManagedTool } from "@/lib/domain/integrations";
import type { StatusTone } from "@/lib/types";
import { cn } from "@/lib/utils";

const STATE_TONE: Record<IntegrationState, StatusTone> = { connected: "good", attention: "warning", off: "neutral" };

/** GA4's bar mark, drawn with plain shapes. */
function AnalyticsMark() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden>
      <rect x="15" y="3" width="5" height="18" rx="2.5" fill="#F9AB00" />
      <rect x="9" y="9" width="5" height="12" rx="2.5" fill="#E37400" />
      <circle cx="5.5" cy="18.5" r="2.5" fill="#E37400" />
    </svg>
  );
}

const ICONS: Record<DataSource["id"], { icon?: LucideIcon; tile: string }> = {
  gsc: { icon: Search, tile: "border border-border bg-card text-[#1a73e8]" },
  ga4: { tile: "bg-[#fef3c7]" },
  teamwork: { icon: SquareCheck, tile: "bg-[#4b2c8a] text-white" },
  forms: { icon: FileInput, tile: "bg-[#e6f2fd] text-[#0060ad]" },
  quickbooks: { icon: CircleDollarSign, tile: "bg-[#2ca01c] text-white" },
  email: { icon: Mail, tile: "bg-[#111827] text-white" },
};

function SourceIcon({ id }: { id: DataSource["id"] }) {
  const { icon: Icon, tile } = ICONS[id];
  return (
    <span aria-hidden className={cn("flex size-10 shrink-0 items-center justify-center rounded-[10px]", tile)}>
      {Icon ? <Icon className="size-5" /> : <AnalyticsMark />}
    </span>
  );
}

function ActionButton({ action, source }: { action: IntegrationAction; source: DataSource }) {
  if (action.kind === "disconnect-google") return <DisconnectGoogleSource source={action.source} label={action.label} />;
  if (action.kind === "disconnect-teamwork") return <DisconnectTeamwork label={action.label} />;
  if (action.kind === "disconnect-forms") return <DisconnectForms label={action.label} />;
  const quiet = action.label === "Disconnect";
  return (
    <Link
      href={action.href}
      aria-label={`${action.label} ${source.name}`}
      className={cn(
        buttonVariants({ variant: quiet ? "ghost" : "outline", size: "sm" }),
        quiet ? "text-ink-quiet" : "border-[#b3dbff] font-semibold text-[#0060ad]",
      )}
    >
      {action.label}
    </Link>
  );
}

function SourceCard({ source }: { source: DataSource }) {
  const off = source.state === "off";
  return (
    <li
      className={cn(
        "flex min-h-[150px] flex-col gap-3 rounded-xl border p-4",
        off ? "border-line-soft bg-[#fcfcfd]" : "border-border bg-card",
      )}
    >
      <div className="flex items-start gap-3.5">
        <SourceIcon id={source.id} />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex flex-wrap items-center gap-2">
            <h3 className="text-[15px] font-semibold text-ink">{source.name}</h3>
            <StatusBadge tone={STATE_TONE[source.state]} label={source.statusLabel} />
          </span>
          <p className="text-[13px] text-ink-quiet">{source.description}</p>
          <p className="text-xs text-ink-quiet">
            Shows in <span className="text-ink-body">{source.showsIn.join(", ")}</span>
          </p>
        </div>
      </div>
      <div className="mt-auto flex flex-col items-start gap-1.5 border-t border-line-soft pt-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
        <span className="max-w-full min-w-0 text-xs break-words text-ink-quiet sm:truncate" title={source.detail}>
          {source.detail}
        </span>
        {source.actions.length > 0 ? (
          <span className="flex shrink-0 items-center gap-1.5">
            {source.actions.map((action) => (
              <ActionButton key={action.label} action={action} source={source} />
            ))}
          </span>
        ) : (
          <span className="shrink-0 text-xs text-ink-quiet">{source.note}</span>
        )}
      </div>
    </li>
  );
}

export function Integrations({ sources, managed }: { sources: DataSource[]; managed: ManagedTool[] }) {
  const connected = sources.filter((source) => source.state === "connected").length;
  return (
    <div className="flex flex-col gap-6">
      <Panel
        id="data-sources"
        title="Data sources"
        description="The tools this dashboard reads from and sends through. Keys live in the server settings; Search Console, Google Analytics, Teamwork, website forms and QuickBooks can be connected from here."
        actions={
          <span className="text-[13px] text-ink-quiet">
            {connected} of {sources.length} connected
          </span>
        }
      >
        <ul className="grid grid-cols-1 gap-4 min-[900px]:grid-cols-2">
          {sources.map((source) => (
            <SourceCard key={source.id} source={source} />
          ))}
        </ul>
      </Panel>

      <Panel
        id="managed"
        title="Managed by Right Left Agency"
        description="Checks and services the SEO team runs for this account. Nothing to connect."
        flush
      >
        <div className="scroll-thin overflow-x-auto">
          <Table>
            <caption className="sr-only">Managed by Right Left Agency</caption>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Tool</TableHead>
                <TableHead className="hidden sm:table-cell">Shows in</TableHead>
                <TableHead className="hidden md:table-cell">Last activity</TableHead>
                <TableHead className="text-right">Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {managed.map((tool) => (
                <TableRow key={tool.id}>
                  <TableCell>
                    <span className="flex flex-col leading-snug whitespace-normal">
                      <span className="text-sm font-medium text-ink">{tool.name}</span>
                      <span className="text-xs text-ink-quiet">{tool.description}</span>
                      <span className="mt-0.5 text-xs text-ink-body md:hidden">{tool.detail}</span>
                    </span>
                  </TableCell>
                  <TableCell className="hidden text-[13px] text-ink-body sm:table-cell">{tool.showsIn}</TableCell>
                  <TableCell className="hidden text-[13px] text-ink-quiet md:table-cell">{tool.detail}</TableCell>
                  <TableCell className="text-right">
                    <StatusBadge tone={tool.tone} label={tool.statusLabel} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Panel>
    </div>
  );
}
