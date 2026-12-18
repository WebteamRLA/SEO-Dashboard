"use client";

import { useMemo, useState } from "react";
import { CircleCheck, FileSearch } from "lucide-react";
import { ConfirmDialog } from "@/components/data/confirm-dialog";
import { DataTable, type Column } from "@/components/data/data-table";
import { EmptyState } from "@/components/data/empty-state";
import { ExternalLink } from "@/components/data/external-link";
import { ALL, FilterSelect } from "@/components/data/filter-select";
import { MetricCard, MetricGrid } from "@/components/data/metric-card";
import { Panel } from "@/components/data/panel";
import { SearchInput } from "@/components/data/search-input";
import { SegmentedControl } from "@/components/data/segmented-control";
import { StatusBadge } from "@/components/data/status-badge";
import { Button } from "@/components/ui/button";
import { AgentStatusBadge } from "@/features/ai-agents/agent-status-badge";
import { countByState, FINDING_TABS, FindingActions, useFindingAction } from "@/features/ai-agents/finding-review";
import { KeywordPages, KeywordTextCheck } from "@/features/ai-agents/keyword-pages";
import { RunAgentButton } from "@/features/ai-agents/run-agent-button";
import { displayUrl } from "@/features/ai-agents/urls";
import type { FindingState } from "@/lib/data/agents";
import type { PageAgentData, PageFinding } from "@/lib/data/page-agents";
import { formatDate, formatDateTime, formatNumber } from "@/lib/format";
import type { StatusTone } from "@/lib/types";
import { runBrokenLinkAgentNow } from "@/server/agents/broken-links/actions";
import { dismissPageFindings, markPageFindingsFixed, reopenPageFindings, sendPageFindingsToTasks } from "@/server/agents/page-agents/actions";
import { ISSUES, issuesOf, PRIORITY_RANK, type IssuePriority, type PageAgentSlug } from "@/server/agents/page-agents/catalog";

/** The SEO Title & Meta and Keyword Density agents: what they found, page by page. */

const PRIORITY: Record<IssuePriority, { label: string; tone: StatusTone }> = {
  high: { label: "High", tone: "critical" },
  medium: { label: "Medium", tone: "warning" },
  low: { label: "Low", tone: "neutral" },
};

const EMPTY: Record<FindingState, { title: string; description: string }> = {
  open: { title: "Nothing to review", description: "The pages checked have no open issues of this kind." },
  sent: { title: "Nothing waiting in Tasks", description: "Findings sent to Teamwork show here until the page is fixed." },
  fixed: { title: "Nothing fixed in the last 90 days", description: "A finding moves here when the agent sees the page fixed, or someone marks it fixed." },
  dismissed: { title: "Nothing dismissed", description: "Dismiss a finding that is fine as it is; the agent will not raise it again." },
};

const HOW: Record<PageAgentSlug, string[]> = {
  "meta-tags": [
    "Every day at 6:00 UTC it reads each page in the website's sitemap, in the same visit as the Broken Link Agent.",
    "Titles should be 30–60 characters and descriptions 70–160, so Google shows them whole. Each should be used on one page only.",
    "Each page should have one H1 heading. Pages hidden from Google (noindex) are skipped.",
  ],
  "keyword-density": [
    "Every day at 6:00 UTC it reads each page in the website's sitemap and counts the words in its main text, without the menu, footer and forms.",
    "Density is the share of a page's words taken up by a word or phrase.",
    "A page's main search is the Google search that brought it the most clicks, then impressions, in the last 28 days. Searches for our own name are left out.",
    "A title, heading or text uses a search when it has most of the search's words, in any order. Plurals count. Searches with no clicks need 50 impressions before a finding is raised.",
    "Other findings: fewer than 300 words on a page, or one word making up more than 4.5% of it.",
  ],
};

export function PageAgentView({ agentName, purpose, data }: { agentName: string; purpose: string; data: PageAgentData }) {
  const { agent, lastRun, error, running, findings } = data;
  const [tab, setTab] = useState<FindingState>("open");
  const [issue, setIssue] = useState<string>(ALL);
  const [query, setQuery] = useState("");
  const [confirming, setConfirming] = useState(false);
  const { pendingKey, run } = useFindingAction();

  const counts = countByState(findings);
  const inTab = findings.filter((finding) => finding.state === tab);
  const perIssue = new Map<string, number>();
  for (const finding of inTab) perIssue.set(finding.type, (perIssue.get(finding.type) ?? 0) + 1);
  const issueOptions = issuesOf(agent)
    .filter((type) => perIssue.has(type) || type === issue)
    .map((type) => ({ value: type, label: `${ISSUES[type].title} (${formatNumber(perIssue.get(type) ?? 0)})` }));
  const needle = query.trim().toLowerCase();
  const rows = inTab.filter(
    (finding) => (issue === ALL || finding.type === issue) && (!needle || `${finding.url} ${finding.context ?? ""}`.toLowerCase().includes(needle)),
  );
  const highOpen = findings.filter((finding) => finding.state === "open" && ISSUES[finding.type].priority === "high").length;
  const pagesOpen = new Set(findings.filter((finding) => finding.state === "open").map((finding) => finding.url)).size;
  const canSendAll = data.canReview && tab === "open" && issue !== ALL && rows.length > 1;

  const columns = useMemo<Column<PageFinding>[]>(
    () => [
      {
        id: "page",
        header: "Page",
        sortValue: (row) => displayUrl(row.url),
        cell: (row) => (
          <ExternalLink href={row.url} className="block max-w-[150px] truncate sm:max-w-[220px] text-[13px] font-medium">
            {displayUrl(row.url)}
          </ExternalLink>
        ),
      },
      {
        id: "issue",
        header: "Issue",
        sortValue: (row) => PRIORITY_RANK[ISSUES[row.type].priority],
        cell: (row) => {
          const info = ISSUES[row.type];
          return (
            <div className="flex max-w-[300px] min-w-[170px] flex-col items-start gap-1 whitespace-normal">
              <span className="flex flex-wrap items-center gap-1.5 text-[13px] font-medium text-ink">
                {info.title}
                <StatusBadge tone={PRIORITY[info.priority].tone} label={PRIORITY[info.priority].label} variant="tag" />
              </span>
              {row.detail ? <span className="text-xs text-ink-quiet">{row.detail}</span> : null}
            </div>
          );
        },
      },
      {
        id: "now",
        header: "On the page now",
        hideBelow: "lg",
        cell: (row) => {
          const label = ISSUES[row.type].contextLabel;
          return row.context ? (
            <span className="line-clamp-2 max-w-[260px] min-w-[180px] text-[13px] whitespace-normal text-ink-body" title={row.context}>
              {label ? <span className="text-ink-quiet">{label}: </span> : null}
              {row.context}
            </span>
          ) : (
            <span className="text-xs text-ink-quiet">—</span>
          );
        },
      },
      {
        id: "seen",
        header: "First seen",
        hideBelow: "xl",
        sortValue: (row) => row.firstSeenAt,
        cell: (row) => <span className="text-[13px] whitespace-nowrap text-ink-body">{formatDate(row.firstSeenAt)}</span>,
      },
      {
        id: "actions",
        header: "Actions",
        srOnlyHeader: true,
        align: "right",
        cell: (row) => (
          <FindingActions
            finding={row}
            canReview={data.canReview}
            busy={pendingKey === row.id || pendingKey === "all"}
            onSend={() => run(row.id, () => sendPageFindingsToTasks([row.id]))}
            onFixed={() => run(row.id, () => markPageFindingsFixed([row.id]))}
            onDismiss={() => run(row.id, () => dismissPageFindings([row.id]))}
            onReopen={() => run(row.id, () => reopenPageFindings([row.id]))}
          />
        ),
      },
    ],
    [data.canReview, pendingKey, run],
  );

  const selected = issue === ALL ? null : ISSUES[issue as keyof typeof ISSUES];

  return (
    <div className="flex flex-col gap-5">
      <Panel
        title={agentName}
        description={purpose}
        actions={
          <>
            <AgentStatusBadge status="live" />
            {data.canRun ? <RunAgentButton running={running} start={runBrokenLinkAgentNow} /> : null}
          </>
        }
      >
        <div className="flex flex-col gap-1.5 text-[13px] text-ink-body">
          {running ? <p className="font-medium text-ink">Reading the site now. New results appear here in a few minutes.</p> : null}
          {error ? (
            <p className="text-tone-critical-fg">
              The run on {formatDateTime(error.at)} failed: {error.message}
            </p>
          ) : null}
          <p>
            {lastRun
              ? `Last run ${formatDateTime(lastRun.finishedAt)}: checked ${formatNumber(lastRun.result.pagesChecked)} pages.`
              : "The agent has not finished a run yet. It runs every day."}{" "}
            Next run {formatDateTime(data.nextRunAt)}.
          </p>
          {agent === "keyword-density" && lastRun && !lastRun.result.searchConsole ? (
            <p className="text-xs text-ink-quiet">Search Console could not be read in that run, so main searches were not checked.</p>
          ) : null}
        </div>
      </Panel>

      <MetricGrid>
        <MetricCard
          label="Open findings"
          value={formatNumber(counts.open)}
          tone={counts.open > 0 ? "amber" : "neutral"}
          detail={counts.open > 0 ? `On ${formatNumber(pagesOpen)} ${pagesOpen === 1 ? "page" : "pages"}` : "Nothing to review"}
        />
        {agent === "keyword-density" ? (
          <MetricCard label="Pages checked" value={lastRun ? formatNumber(lastRun.result.pagesChecked) : "—"} detail={lastRun ? `On ${formatDate(lastRun.finishedAt)}` : "No run yet"} />
        ) : (
          <MetricCard label="High priority" value={formatNumber(highOpen)} tone={highOpen > 0 ? "amber" : "neutral"} detail="Open, and best fixed first" />
        )}
        <MetricCard label="Sent to Tasks" value={formatNumber(counts.sent)} tone="blue" detail="Being fixed in Teamwork" />
        <MetricCard label="Fixed in the last 30 days" value={formatNumber(data.fixedRecently)} tone="green" detail="Seen fixed, or marked fixed" />
      </MetricGrid>

      <Panel
        title="Findings"
        description={selected ? selected.fix : "Each row is one issue on one page. Pick an issue to send all its pages to Tasks as one task."}
        actions={
          canSendAll ? (
            <Button size="sm" onClick={() => setConfirming(true)} disabled={pendingKey !== null}>
              Send {formatNumber(rows.length)} pages as one task
            </Button>
          ) : null
        }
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
            <FilterSelect label="Filter by issue" allLabel="All issues" value={issue} options={issueOptions} onChange={setIssue} />
            <SearchInput value={query} onChange={setQuery} placeholder="Search pages" className="sm:w-[220px]" />
          </div>
        }
      >
        {rows.length === 0 ? (
          <EmptyState
            icon={tab === "open" ? CircleCheck : FileSearch}
            title={lastRun || tab !== "open" ? EMPTY[tab].title : "No results yet"}
            description={lastRun || tab !== "open" ? EMPTY[tab].description : "Findings appear here after the agent's first run."}
          />
        ) : (
          <DataTable
            key={`${tab}-${issue}`}
            caption={`${FINDING_TABS.find((item) => item.value === tab)?.label} findings`}
            columns={columns}
            rows={rows}
            getRowId={(row) => row.id}
            defaultSort={{ columnId: "issue", direction: "asc" }}
            pageSize={20}
            bare
          />
        )}
      </Panel>

      {agent === "keyword-density" ? (
        <>
          <KeywordPages pages={data.pages} />
          <KeywordTextCheck />
        </>
      ) : null}

      <Panel title="How the agent works" headingLevel={2}>
        <ul className="list-disc space-y-1.5 pl-4 text-[13px] leading-normal text-ink-body marker:text-ink-quiet">
          {HOW[agent].map((line) => (
            <li key={line}>{line}</li>
          ))}
          <li>Send to Tasks adds a task to the SEO project in Teamwork. When a later run sees the page fixed, the finding moves to Fixed by itself.</li>
          <li>Nothing on the website is changed by the agent.</li>
        </ul>
      </Panel>

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Send ${formatNumber(rows.length)} pages to Tasks?`}
        description={`This adds one task, "${selected?.title ?? ""}: ${formatNumber(rows.length)} pages", to the SEO project in Teamwork, listing every page.`}
        confirmLabel="Send to Tasks"
        onConfirm={() => run("all", () => sendPageFindingsToTasks(rows.map((row) => row.id)))}
      />
    </div>
  );
}
