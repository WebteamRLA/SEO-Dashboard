"use client";

import { Fragment, useState, type ReactNode } from "react";
import { Check, ChevronDown } from "lucide-react";
import { ColumnChart } from "@/components/charts/column-chart";
import { RankedBars } from "@/components/charts/ranked-bars";
import { MetricCard, MetricGrid, type MetricDelta } from "@/components/data/metric-card";
import { Panel } from "@/components/data/panel";
import { SourceNotice } from "@/components/data/source-notice";
import type { AiVisibilityData, QuestionRow } from "@/lib/data/ai-visibility";
import type { AiVisits, SourceResult } from "@/lib/data/google";
import { AI_TOOL_IDS, AI_TOOL_LABEL, type AiToolId } from "@/lib/domain/ai-visibility";
import { formatDayShort, formatNumber, formatPercent } from "@/lib/format";
import { cn } from "@/lib/utils";
import { tileChange } from "@/features/traffic/delta";
import { shortenMiddle } from "@/features/traffic/paths";
import { AddCompetitorButton, PendingCompetitors } from "./add-competitor";
import { ChangeQuestionButton, PendingQuestions } from "./change-question";
import { GenerateQuestionsButton } from "./generate-questions-button";
import { RemoveCompetitor } from "./remove-competitor";
import { ToolLogo } from "./tool-logo";

/** "+3" against the baseline check, or why there is nothing to compare. */
function countChange(current: number, base: AiVisibilityData["view"]["baseline"], pick: "recommended" | "citedPages"): { delta?: MetricDelta; detail?: string } {
  if (!base) return { detail: "First check" };
  const diff = current - base[pick];
  const detail = base.kind === "before-period" ? `vs. ${formatDayShort(base.date)} check` : "since tracking started";
  if (diff === 0) return { delta: { text: "No change", direction: "flat" }, detail };
  return { delta: { text: `${diff > 0 ? "+" : "−"}${Math.abs(diff)}`, direction: diff > 0 ? "up" : "down" }, detail };
}

/** The tile's context line: the change, or why there is none. */
function tileDetail(view: AiVisibilityData["view"], current: number, pick: "recommended" | "citedPages"): { delta?: MetricDelta; detail?: string } {
  if (!view.snapshot) return { detail: "No check yet" };
  if (view.snapshotBeforePeriod) return { detail: `No check in this period · from ${formatDayShort(view.snapshot.date)}` };
  return countChange(current, view.baseline, pick);
}

function RecommendedMark() {
  return (
    <span role="img" aria-label="Recommended" className="inline-flex size-[18px] items-center justify-center rounded-full bg-[#16A34A]">
      <Check className="size-[11px] text-white" strokeWidth={4} aria-hidden />
    </span>
  );
}

function NotMentionedMark() {
  return <span role="img" aria-label="Not mentioned" className="inline-block size-2 rounded-full bg-[#D1D5DB] dark:bg-[#4B5563]" />;
}

function NotAskedMark() {
  return (
    <span role="img" aria-label="Not checked" className="text-xs text-ink-quiet">
      —
    </span>
  );
}

function ToolName({ tool }: { tool: AiToolId }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <ToolLogo tool={tool} size={12} />
      {AI_TOOL_LABEL[tool]}
    </span>
  );
}

/** A horizontally scrolling wrapper so the five tool columns never squeeze the text on a phone. */
function ScrollTable({ children, minWidth }: { children: ReactNode; minWidth: number }) {
  return (
    <div className="overflow-x-auto">
      <div style={{ minWidth }}>{children}</div>
    </div>
  );
}

export function AiVisibilityView({
  data,
  visits,
  rangeLabel,
  setupNotice,
}: {
  data: AiVisibilityData;
  visits: SourceResult<AiVisits>;
  /** "Nov 1 – 30, 2026". */
  rangeLabel: string;
  /** Shown above everything: not connected, running, or the last check failed. */
  setupNotice: ReactNode;
}) {
  const { view } = data;
  const snapshot = view.snapshot;
  const brand = view.companies.find((row) => row.isBrand)?.name ?? "Right Left Agency";
  const snapLabel = snapshot ? `Check of ${formatDayShort(snapshot.date)}${view.snapshotBeforePeriod ? " (before this period)" : ""}` : "";

  const [open, setOpen] = useState<AiToolId | null>(null);

  const visitData = visits.status === "ok" ? visits.data : null;
  const visitTotal = visitData?.totals.current ?? 0;

  return (
    <>
      {setupNotice}

      <MetricGrid>
        <MetricCard
          tone="blue"
          label="AI recommendations"
          value={snapshot ? formatNumber(view.recommended) : "—"}
          suffix={snapshot ? `/${snapshot.questions} questions` : undefined}
          {...tileDetail(view, view.recommended, "recommended")}
        />
        <MetricCard
          tone="blue"
          label="Visits from AI tools"
          value={visitData ? formatNumber(visitTotal) : "—"}
          {...(visitData ? tileChange("percent", visitTotal, visitData.totals.previous) : { detail: visits.status === "ok" ? undefined : visits.message })}
        />
        <MetricCard
          label="Pages AI tools cite"
          value={snapshot ? formatNumber(view.citedPages) : "—"}
          {...tileDetail(view, view.citedPages, "citedPages")}
        />
      </MetricGrid>

      <div className="grid grid-cols-1 items-start gap-4 min-[1100px]:grid-cols-2">
        <Panel title="Recommendations over time" description={`One buyer question per AI tool, asked every week · ${rangeLabel}`}>
          {view.checks.length > 0 ? (
            <ColumnChart
              height={168}
              label="AI tools that recommend the company, by weekly check"
              data={view.checks.map((check) => ({ label: formatDayShort(check.date), value: check.recommended }))}
            />
          ) : (
            <p className="py-6 text-[13px] text-ink-quiet">
              {view.trackingSince
                ? `No AI checks in this period. Tracking started ${formatDayShort(view.trackingSince)}.`
                : data.connected
                  ? "No AI check has run yet. The first one runs on Monday, or an admin can run it now."
                  : "No AI check has run yet. Checks start once DataForSEO is connected."}
            </p>
          )}
        </Panel>

        <Panel
          title="Visits from AI tools"
          description="People who clicked through from an AI answer to the site · Google's AI answers count as Google search"
        >
          {visits.status !== "ok" ? (
            <SourceNotice source={visits} />
          ) : visitData && visitData.tools.length > 0 ? (
            <RankedBars
              label="Visits from AI tools by tool"
              labelWidth={130}
              rows={visitData.tools.map((row) => ({
                label: row.tool,
                value: row.visits,
                display: formatNumber(row.visits),
                secondary: formatPercent((row.visits / Math.max(visitTotal, 1)) * 100),
              }))}
            />
          ) : (
            <p className="py-6 text-[13px] text-ink-quiet">No visits from AI tools in this period.</p>
          )}
        </Panel>
      </div>

      {snapshot ? (
        <>
          <Panel
            flush
            title={`${brand} vs. competitors`}
            description={`One buyer question per AI tool · 1 means its answer names the company · ${snapLabel}`}
            actions={data.canEditConfig ? <AddCompetitorButton tracked={data.competitors} canRun={data.canRun} /> : null}
          >
            <ScrollTable minWidth={720}>
              <div role="table" aria-label={`${brand} vs. competitors`}>
                <div role="row" className="grid h-10 grid-cols-[minmax(180px,1fr)_repeat(5,96px)_104px] items-center border-b border-line pl-5 text-xs font-medium text-ink-quiet">
                  <span role="columnheader">Company</span>
                  {AI_TOOL_IDS.map((tool) => (
                    <span role="columnheader" key={tool} className="text-center">
                      <ToolName tool={tool} />
                    </span>
                  ))}
                  <span role="columnheader" className="border-l border-line text-center">
                    Total
                  </span>
                </div>
                {view.companies.map((row) => (
                  <div
                    role="row"
                    key={row.name}
                    className={cn(
                      "group grid h-12 grid-cols-[minmax(180px,1fr)_repeat(5,96px)_104px] items-center pl-5 text-sm tabular-nums",
                      row.isBrand ? "bg-tone-info-bg" : "border-t border-line-soft",
                    )}
                  >
                    <span role="rowheader" className="flex min-w-0 items-center gap-1.5 pr-3">
                      <span className={cn("truncate", row.isBrand ? "font-semibold text-tone-info-fg" : "font-medium text-ink")}>{row.name}</span>
                      {!row.isBrand && data.canEditConfig && data.trackedCompetitors.includes(row.name) ? <RemoveCompetitor name={row.name} /> : null}
                    </span>
                    {AI_TOOL_IDS.map((tool) => (
                      <span role="cell" key={tool} className={cn("text-center", row.isBrand ? "font-semibold text-tone-info-fg" : "text-ink-body")}>
                        {row.tools[tool] === null ? (
                          <span role="img" className="text-ink-quiet" aria-label="Not checked">
                            —
                          </span>
                        ) : (
                          row.tools[tool]
                        )}
                      </span>
                    ))}
                    <span
                      role="cell"
                      className={cn(
                        "flex items-center justify-center self-stretch border-l border-line font-bold",
                        row.isBrand ? "text-tone-info-fg" : "text-ink",
                      )}
                    >
                      {row.total}
                    </span>
                  </div>
                ))}
              </div>
            </ScrollTable>
            {data.canEditConfig ? <PendingCompetitors pending={data.pendingCompetitors} canRun={data.canRun} /> : null}
          </Panel>

          <Panel
            flush
            id="buyer-questions"
            title="Buyer questions"
            description={`One question for each AI tool, and who gets named · Latest check ${formatDayShort(snapshot.date)} · Select a question to read the answer`}
            actions={
              data.canEditConfig ? (
                <div className="flex items-center gap-2">
                  <GenerateQuestionsButton account={data.charge.account} disabled={!data.connected || data.running} />
                  <ChangeQuestionButton canRun={data.canRun} />
                </div>
              ) : null
            }
          >
            <ScrollTable minWidth={700}>
              <div role="table" aria-label="Buyer questions">
                <div role="row" className="grid h-10 grid-cols-[minmax(260px,1fr)_130px_110px_minmax(150px,200px)] items-center border-b border-line px-5 text-xs font-medium text-ink-quiet">
                  <span role="columnheader">Question</span>
                  <span role="columnheader">Asked of</span>
                  <span role="columnheader" className="text-center">
                    Result
                  </span>
                  <span role="columnheader" className="pl-3">
                    Competitors named
                  </span>
                </div>
                {view.questions.map((question) => {
                  const expanded = open === question.tool;
                  return (
                    <Fragment key={question.tool}>
                      <div
                        role="row"
                        onClick={() => setOpen(expanded ? null : question.tool)}
                        className="grid cursor-pointer grid-cols-[minmax(260px,1fr)_130px_110px_minmax(150px,200px)] items-center border-t border-line-soft px-5 py-2.5 first:border-t-0 hover:bg-surface-subtle"
                      >
                        <span role="cell" className="min-w-0">
                          <button
                            type="button"
                            aria-expanded={expanded}
                            onClick={(event) => {
                              event.stopPropagation();
                              setOpen(expanded ? null : question.tool);
                            }}
                            className="flex min-w-0 items-start gap-2 rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <ChevronDown
                              className={cn("mt-0.5 size-4 shrink-0 text-ink-quiet transition-transform", expanded ? "rotate-180" : "-rotate-90")}
                              aria-hidden
                            />
                            <span className="flex min-w-0 flex-col gap-0.5">
                              <span className="text-sm font-medium text-ink">“{question.text}”</span>
                              {question.firstRecommended ? (
                                <span className="text-xs text-ink-quiet">First named {formatDayShort(question.firstRecommended)}</span>
                              ) : null}
                            </span>
                          </button>
                        </span>
                        <span role="cell" className="text-[13px] font-medium text-ink-body">
                          <ToolName tool={question.tool} />
                        </span>
                        <span role="cell" className="flex justify-center">
                          {question.verdict === "yes" ? <RecommendedMark /> : question.verdict === "no" ? <NotMentionedMark /> : <NotAskedMark />}
                        </span>
                        <span role="cell" className="flex flex-wrap gap-1 pl-3">
                          {question.competitors.length > 0 ? (
                            question.competitors.map((name) => (
                              <span key={name} className="rounded-md bg-muted px-1.5 py-0.5 text-xs font-medium text-ink-body">
                                {name}
                              </span>
                            ))
                          ) : (
                            <span className="text-xs text-ink-quiet">—</span>
                          )}
                        </span>
                      </div>
                      {expanded ? (
                        <div role="row">
                          <div role="cell">
                            <AnswerDetail question={question} brand={brand} />
                          </div>
                        </div>
                      ) : null}
                    </Fragment>
                  );
                })}
              </div>
            </ScrollTable>
            {data.canEditConfig ? <PendingQuestions pending={data.pendingQuestions} canRun={data.canRun} /> : null}
          </Panel>

          <Panel flush title="Pages AI tools cite" description={`Pages on the site that AI answers link to as a source · Latest check ${formatDayShort(snapshot.date)}`}>
            {view.pages.length === 0 ? (
              <p className="px-5 py-8 text-center text-[13px] text-ink-quiet">No answer in this check linked to a page on the site.</p>
            ) : (
              <div role="table" aria-label="Pages AI tools cite">
                <div role="row" className="grid h-10 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 border-b border-line px-5 text-xs font-medium text-ink-quiet sm:grid-cols-[minmax(0,1fr)_150px]">
                  <span role="columnheader">Page</span>
                  <span role="columnheader">Cited by</span>
                </div>
                {view.pages.map((page) => (
                  <div
                    role="row"
                    key={page.path}
                    className="grid h-12 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 border-t border-line-soft px-5 text-[13px] first-of-type:border-t-0 sm:grid-cols-[minmax(0,1fr)_150px]"
                  >
                    <span role="cell" className="truncate font-medium text-ink" title={page.path}>
                      {page.path === "/" ? "/ (home page)" : shortenMiddle(page.path)}
                    </span>
                    <span role="cell" className="flex gap-1">
                      {page.tools.map((tool) => (
                        <ToolLogo key={tool} tool={tool} size={12} labelled />
                      ))}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </>
      ) : null}
    </>
  );
}

/** The start of the tool's answer, so the team can see why it counted or not. */
function AnswerDetail({ question, brand }: { question: QuestionRow; brand: string }) {
  const { verdict } = question;
  return (
    <div className="border-t border-line-soft bg-surface-subtle px-5 py-4">
      <div className="flex min-w-0 flex-col gap-1.5 rounded-lg border border-line bg-card p-3">
        <span className="flex items-center gap-2 text-xs font-semibold text-ink">
          <ToolName tool={question.tool} />
          <span className={cn("ml-auto font-medium", verdict === "yes" ? "text-tone-good-fg" : "text-ink-quiet")}>
            {verdict === "yes" ? `Names ${brand}` : verdict === "no" ? "Does not name you" : "Not checked"}
          </span>
        </span>
        <p className="text-xs leading-[18px] text-ink-body">
          {question.excerpt ?? (verdict === "none" ? "This tool did not answer this question in the latest check." : "No answer text was kept for this check.")}
        </p>
      </div>
    </div>
  );
}
