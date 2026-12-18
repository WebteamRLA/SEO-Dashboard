"use client";

import { useState } from "react";
import { ArrowRight, CircleCheck, Link2Off } from "lucide-react";
import { DataTable, type Column } from "@/components/data/data-table";
import { EmptyState } from "@/components/data/empty-state";
import { ExternalLink } from "@/components/data/external-link";
import { MetricCard, MetricGrid } from "@/components/data/metric-card";
import { Panel } from "@/components/data/panel";
import { SegmentedControl } from "@/components/data/segmented-control";
import { StatusBadge, Tag } from "@/components/data/status-badge";
import { AgentStatusBadge } from "@/features/ai-agents/agent-status-badge";
import { countByState, FINDING_TABS, FindingActions, useFindingAction } from "@/features/ai-agents/finding-review";
import { RunAgentButton } from "@/features/ai-agents/run-agent-button";
import { displayUrl } from "@/features/ai-agents/urls";
import type { BrokenLinkAgentData, BrokenLinkFinding, FindingState, LinkKind } from "@/lib/data/agents";
import { formatDate, formatDateTime, formatNumber } from "@/lib/format";
import {
  dismissBrokenLink,
  markBrokenLinkFixed,
  reopenBrokenLink,
  runBrokenLinkAgentNow,
  sendBrokenLinkToTasks,
} from "@/server/agents/broken-links/actions";

const plural = (n: number, one: string, many = `${one}s`) => `${formatNumber(n)} ${n === 1 ? one : many}`;

type KindFilter = "all" | LinkKind;
const KIND_OPTIONS: { value: KindFilter; label: string }[] = [
  { value: "all", label: "All links" },
  { value: "internal", label: "Our site" },
  { value: "external", label: "Other sites" },
];

const EMPTY: Record<FindingState, { title: string; description: string }> = {
  open: { title: "No broken links to review", description: "Every link on the pages checked works, or the team has already dealt with it." },
  sent: { title: "Nothing waiting in Tasks", description: "Findings sent to Teamwork show here until the link works again." },
  fixed: { title: "Nothing fixed in the last 90 days", description: "A finding moves here when the agent sees the link working, or someone marks it fixed." },
  dismissed: { title: "Nothing dismissed", description: "Dismiss a finding that is not a real problem; the agent will not raise it again." },
};

function RunSummary({ data }: { data: BrokenLinkAgentData }) {
  const { lastRun, error, running, nextRunAt } = data;
  const next = `Next run ${formatDateTime(nextRunAt)}.`;
  return (
    <div className="flex flex-col gap-1.5 text-[13px] text-ink-body">
      {running ? <p className="font-medium text-ink">Running now. New findings appear here in a few minutes.</p> : null}
      {error ? (
        <p className="text-tone-critical-fg">
          The run on {formatDateTime(error.at)} failed: {error.message}
        </p>
      ) : null}
      {lastRun ? (
        <>
          <p>
            Last run {formatDateTime(lastRun.finishedAt)}: read {formatNumber(lastRun.result.pagesRead)} of{" "}
            {plural(lastRun.result.pagesInSitemap, "page")} and checked {plural(lastRun.result.internalChecked, "link")} to our pages and{" "}
            {formatNumber(lastRun.result.externalChecked)} to other sites. {next}
          </p>
          {!lastRun.result.complete ? (
            <p className="text-xs text-ink-quiet">
              That run did not reach every page or link in its time. The next run starts with the pages it missed.
            </p>
          ) : null}
          {lastRun.result.notChecked > 0 ? (
            <p className="text-xs text-ink-quiet">
              {plural(lastRun.result.notChecked, "link")} could not be checked: the other site blocked the check or was too slow. They are
              not counted as broken.
            </p>
          ) : null}
        </>
      ) : (
        <p>The agent has not finished a run yet. It runs every day. {next}</p>
      )}
    </div>
  );
}

export function BrokenLinkView({ agentName, purpose, data }: { agentName: string; purpose: string; data: BrokenLinkAgentData }) {
  const [tab, setTab] = useState<FindingState>("open");
  const [kind, setKind] = useState<KindFilter>("all");
  const { pendingKey, run } = useFindingAction();

  const counts = countByState(data.findings);
  const rows = data.findings.filter((finding) => finding.state === tab && (kind === "all" || finding.kind === kind));

  const actions = (finding: BrokenLinkFinding) => (
    <FindingActions
      finding={finding}
      canReview={data.canReview}
      busy={pendingKey === finding.id}
      onSend={() => run(finding.id, () => sendBrokenLinkToTasks(finding.id))}
      onFixed={() => run(finding.id, () => markBrokenLinkFixed(finding.id))}
      onDismiss={() => run(finding.id, () => dismissBrokenLink(finding.id))}
      onReopen={() => run(finding.id, () => reopenBrokenLink(finding.id))}
    />
  );

  const columns: Column<BrokenLinkFinding>[] = [
    {
      id: "page",
      header: "Page",
      sortValue: (row) => displayUrl(row.sourceUrl),
      cell: (row) => (
        <ExternalLink href={row.sourceUrl} className="block max-w-[220px] truncate text-[13px] font-medium">
          {displayUrl(row.sourceUrl)}
        </ExternalLink>
      ),
    },
    {
      id: "link",
      header: "Broken link",
      sortValue: (row) => displayUrl(row.targetUrl, row.kind),
      cell: (row) => (
        <div className="flex min-w-0 flex-col items-start gap-1">
          <span className="block max-w-[260px] truncate text-[13px] text-ink" title={row.targetUrl}>
            {displayUrl(row.targetUrl, row.kind)}
          </span>
          <Tag>{row.kind === "internal" ? "Our site" : "Other site"}</Tag>
        </div>
      ),
    },
    {
      id: "problem",
      header: "Problem",
      sortValue: (row) => row.statusCode,
      cell: (row) => <StatusBadge tone={row.state === "fixed" ? "neutral" : "critical"} label={row.problem} variant="tag" />,
    },
    {
      id: "fix",
      header: "Suggested fix",
      hideBelow: "lg",
      cell: (row) =>
        row.suggestion ? (
          <span className="flex items-center gap-1 text-[13px]">
            <ArrowRight className="size-3.5 shrink-0 text-ink-quiet" aria-label="Redirect to" />
            <ExternalLink href={row.suggestion} className="block max-w-[200px] truncate">
              {displayUrl(row.suggestion)}
            </ExternalLink>
          </span>
        ) : (
          <span className="text-xs text-ink-quiet">{row.kind === "external" ? "Replace or remove the link" : "No close match"}</span>
        ),
    },
    {
      id: "seen",
      header: "First seen",
      hideBelow: "md",
      sortValue: (row) => row.firstSeenAt,
      cell: (row) => <span className="text-[13px] whitespace-nowrap text-ink-body">{formatDate(row.firstSeenAt)}</span>,
    },
    { id: "actions", header: "Actions", srOnlyHeader: true, align: "right", cell: actions },
  ];

  return (
    <div className="flex flex-col gap-5">
      <Panel
        title={agentName}
        description={purpose}
        actions={
          <>
            <AgentStatusBadge status="live" />
            {data.canRun ? <RunAgentButton running={data.running} start={runBrokenLinkAgentNow} /> : null}
          </>
        }
      >
        <RunSummary data={data} />
      </Panel>

      <MetricGrid>
        <MetricCard
          label="Open broken links"
          value={formatNumber(counts.open)}
          tone={counts.open > 0 ? "amber" : "neutral"}
          detail={counts.open > 0 ? "Waiting for the team's review" : "Nothing to review"}
        />
        <MetricCard label="Sent to Tasks" value={formatNumber(counts.sent)} tone="blue" detail="Being fixed in Teamwork" />
        <MetricCard label="Fixed in the last 30 days" value={formatNumber(data.fixedRecently)} tone="green" detail="Seen working, or marked fixed" />
        <MetricCard
          label="Pages checked"
          value={data.lastRun ? formatNumber(data.lastRun.result.pagesRead) : "—"}
          suffix={data.lastRun ? `/${formatNumber(data.lastRun.result.pagesInSitemap)}` : undefined}
          detail={data.lastRun ? `On ${formatDate(data.lastRun.finishedAt)}` : "No run yet"}
        />
      </MetricGrid>

      <Panel
        title="Findings"
        description="Each row is one broken link on one page. Send it to Tasks to get it fixed, or dismiss it if it is not a real problem."
        flush
        toolbar={
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedControl
              label="Finding status"
              className="max-w-full overflow-x-auto overflow-y-hidden [scrollbar-width:none]"
              value={tab}
              onChange={setTab}
              options={FINDING_TABS.map((item) => ({ value: item.value, label: `${item.label} (${formatNumber(counts[item.value])})` }))}
            />
            <SegmentedControl label="Link type" value={kind} onChange={setKind} options={KIND_OPTIONS} />
          </div>
        }
      >
        {rows.length === 0 ? (
          <EmptyState
            icon={tab === "open" ? CircleCheck : Link2Off}
            title={data.lastRun || tab !== "open" ? EMPTY[tab].title : "No results yet"}
            description={data.lastRun || tab !== "open" ? EMPTY[tab].description : "Findings appear here after the agent's first run."}
          />
        ) : (
          <DataTable
            caption={`${FINDING_TABS.find((item) => item.value === tab)?.label} broken links`}
            columns={columns}
            rows={rows}
            getRowId={(row) => row.id}
            defaultSort={{ columnId: "seen", direction: "desc" }}
            pageSize={20}
            bare
          />
        )}
      </Panel>

      <Panel title="How the agent works" headingLevel={2}>
        <ul className="list-disc space-y-1.5 pl-4 text-[13px] leading-normal text-ink-body marker:text-ink-quiet">
          <li>Every day at 6:00 UTC (early morning in New York) it reads each page in the website&apos;s sitemap and checks every link on it.</li>
          <li>
            A link to our own site is broken when the page answers with an error. A link to another site is broken only when that page
            is gone (404 or 410) or the website no longer exists; sites that block checks are never reported.
          </li>
          <li>For our own pages it suggests the working page whose address matches best, to redirect the old address to.</li>
          <li>
            Send to Tasks adds a task to the SEO project in Teamwork. When a later run sees the link working, or off the page, the finding
            moves to Fixed by itself.
          </li>
          <li>Nothing on the website is changed by the agent.</li>
        </ul>
      </Panel>
    </div>
  );
}
