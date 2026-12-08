"use client";

import { Fragment, useMemo, useState, type ReactNode } from "react";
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
import { AddQuestion } from "./add-question";
import { ToolLogo } from "./tool-logo";

/** Questions listed before "Show all". */
const QUESTION_LIMIT = 10;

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

function ToolHeader({ tool, compact = false }: { tool: AiToolId; compact?: boolean }) {
  return (
    <span className="inline-flex items-center justify-center gap-1.5 text-xs font-medium text-ink-quiet">
      <ToolLogo tool={tool} size={12} />
      <span className={compact ? "sr-only xl:not-sr-only" : undefined}>{AI_TOOL_LABEL[tool]}</span>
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

  const [filter, setFilter] = useState("All");
  const [showAll, setShowAll] = useState(false);
  const [open, setOpen] = useState<string | null>(null);

  const topics = useMemo(() => [...new Set(view.questions.map((question) => question.topic))], [view.questions]);
  const recommended = (question: QuestionRow) => question.score > 0;
  const filters = ["All", "Recommended", "Not yet", ...topics];
  const matches = (question: QuestionRow, name: string) =>
    name === "All" ? true : name === "Recommended" ? recommended(question) : name === "Not yet" ? !recommended(question) : question.topic === name;
  const listed = view.questions.filter((question) => matches(question, filter));
  const shown = showAll ? listed : listed.slice(0, QUESTION_LIMIT);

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
        <Panel title="Recommendations over time" description={`The same buyer questions, asked every week · ${rangeLabel}`}>
          {view.checks.length > 0 ? (
            <ColumnChart
              height={168}
              label="Buyer questions where an AI tool recommends the company, by weekly check"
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
          <Panel flush title={`${brand} vs. competitors`} description={`Buyer questions (out of ${snapshot.questions}) where each AI tool names the company · ${snapLabel}`}>
            <ScrollTable minWidth={720}>
              <div role="table" aria-label={`${brand} vs. competitors`}>
                <div role="row" className="grid h-10 grid-cols-[minmax(180px,1fr)_repeat(5,96px)_104px] items-center border-b border-line pl-5 text-xs font-medium text-ink-quiet">
                  <span role="columnheader">Company</span>
                  {AI_TOOL_IDS.map((tool) => (
                    <span role="columnheader" key={tool} className="text-center">
                      <ToolHeader tool={tool} />
                    </span>
                  ))}
                  <span role="columnheader" className="border-l border-line text-center">
                    Any AI tool
                  </span>
                </div>
                {view.companies.map((row) => (
                  <div
                    role="row"
                    key={row.name}
                    className={cn(
                      "grid h-12 grid-cols-[minmax(180px,1fr)_repeat(5,96px)_104px] items-center pl-5 text-sm tabular-nums",
                      row.isBrand ? "bg-tone-info-bg" : "border-t border-line-soft",
                    )}
                  >
                    <span role="rowheader" className={cn("truncate", row.isBrand ? "font-semibold text-tone-info-fg" : "font-medium text-ink")}>
                      {row.name}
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
          </Panel>

          <Panel
            flush
            id="buyer-questions"
            title="Buyer questions"
            description={`What buyers ask AI tools, and who gets named · Latest check ${formatDayShort(snapshot.date)} · Select a question to read the answers`}
            actions={
              <span className="flex items-center gap-3 text-xs text-ink-quiet">
                <span className="flex items-center gap-1.5">
                  <RecommendedMark />
                  {brand} named
                </span>
                <span className="flex items-center gap-1.5">
                  <NotMentionedMark />
                  Not mentioned
                </span>
              </span>
            }
            toolbar={
              <div role="group" aria-label="Show" className="flex flex-wrap gap-1.5">
                {filters.map((name) => {
                  const on = name === filter;
                  return (
                    <button
                      key={name}
                      type="button"
                      aria-pressed={on}
                      onClick={() => {
                        setFilter(name);
                        setShowAll(false);
                      }}
                      className={cn(
                        "inline-flex h-7 items-center gap-1.5 rounded-full border pr-2.5 pl-3 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        on ? "border-[#B3DBFF] bg-tone-info-bg font-semibold text-tone-info-fg dark:border-tone-info-fg/40" : "border-line bg-card font-medium text-ink-body hover:bg-muted",
                      )}
                    >
                      {name}
                      <span className={cn("text-xs font-semibold", on ? "text-tone-info-fg" : "text-ink-quiet")}>
                        {view.questions.filter((question) => matches(question, name)).length}
                      </span>
                    </button>
                  );
                })}
              </div>
            }
          >
            <ScrollTable minWidth={820}>
              <div role="table" aria-label="Buyer questions">
                <div role="row" className="grid h-10 grid-cols-[minmax(260px,1fr)_repeat(5,64px)_minmax(150px,200px)] items-center border-b border-line px-5 text-xs font-medium text-ink-quiet xl:grid-cols-[minmax(260px,1fr)_repeat(5,96px)_minmax(150px,200px)]">
                  <span role="columnheader">Question</span>
                  {AI_TOOL_IDS.map((tool) => (
                    <span role="columnheader" key={tool} className="text-center">
                      <ToolHeader tool={tool} compact />
                    </span>
                  ))}
                  <span role="columnheader" className="pl-3">
                    Named instead
                  </span>
                </div>
                {shown.length === 0 ? (
                  <div role="row">
                    <p role="cell" className="px-5 py-8 text-center text-[13px] text-ink-quiet">
                      No questions match this filter.
                    </p>
                  </div>
                ) : (
                  shown.map((question) => {
                    const expanded = open === question.id;
                    return (
                      <Fragment key={question.id}>
                        <div
                          role="row"
                          onClick={() => setOpen(expanded ? null : question.id)}
                          className="grid cursor-pointer grid-cols-[minmax(260px,1fr)_repeat(5,64px)_minmax(150px,200px)] items-center border-t border-line-soft px-5 py-2.5 first:border-t-0 hover:bg-surface-subtle xl:grid-cols-[minmax(260px,1fr)_repeat(5,96px)_minmax(150px,200px)]"
                        >
                          <span role="cell" className="min-w-0">
                            <button
                              type="button"
                              aria-expanded={expanded}
                              onClick={(event) => {
                                event.stopPropagation();
                                setOpen(expanded ? null : question.id);
                              }}
                              className="flex min-w-0 items-start gap-2 rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              <ChevronDown
                                className={cn("mt-0.5 size-4 shrink-0 text-ink-quiet transition-transform", expanded ? "rotate-180" : "-rotate-90")}
                                aria-hidden
                              />
                              <span className="flex min-w-0 flex-col gap-0.5">
                                <span className="text-sm font-medium text-ink">“{question.text}”</span>
                                <span className="text-xs text-ink-quiet">
                                  {question.topic}
                                  {question.firstRecommended ? ` · First named ${formatDayShort(question.firstRecommended)}` : ""}
                                </span>
                              </span>
                            </button>
                          </span>
                          {AI_TOOL_IDS.map((tool) => (
                            <span role="cell" key={tool} className="flex justify-center">
                              {question.tools[tool] === "yes" ? (
                                <RecommendedMark />
                              ) : question.tools[tool] === "no" ? (
                                <NotMentionedMark />
                              ) : (
                                <NotAskedMark />
                              )}
                            </span>
                          ))}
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
                  })
                )}
              </div>
            </ScrollTable>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-5 py-3 text-xs text-ink-quiet">
              <span>
                Showing {shown.length} of {listed.length} questions · Most recommended first
              </span>
              {listed.length > QUESTION_LIMIT ? (
                <button
                  type="button"
                  onClick={() => setShowAll((value) => !value)}
                  className="h-7 rounded-full border border-line px-3 text-[13px] font-medium text-ink-body outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {showAll ? "Show fewer" : `Show all ${listed.length} questions`}
                </button>
              ) : null}
            </div>
            {data.canEditQuestions ? (
              <AddQuestion
                topics={data.questionTopics}
                defaultTopic={topics.includes(filter) ? filter : null}
                pending={data.pendingQuestions}
                full={data.questionsFull}
                canRun={data.canRun}
              />
            ) : null}
          </Panel>

          <Panel flush title="Pages AI tools cite" description={`Pages on the site that AI answers link to as a source · Latest check ${formatDayShort(snapshot.date)}`}>
            {view.pages.length === 0 ? (
              <p className="px-5 py-8 text-center text-[13px] text-ink-quiet">No answer in this check linked to a page on the site.</p>
            ) : (
              <div role="table" aria-label="Pages AI tools cite">
                <div role="row" className="grid h-10 grid-cols-[minmax(0,1fr)_52px_auto] items-center gap-x-3 border-b border-line px-5 text-xs font-medium text-ink-quiet sm:grid-cols-[minmax(0,1fr)_120px_150px]">
                  <span role="columnheader">Page</span>
                  <span role="columnheader" className="text-right">
                    <span className="sm:hidden">Answers</span>
                    <span className="hidden sm:inline">Answers citing it</span>
                  </span>
                  <span role="columnheader">Cited by</span>
                </div>
                {view.pages.map((page) => (
                  <div
                    role="row"
                    key={page.path}
                    className="grid h-12 grid-cols-[minmax(0,1fr)_52px_auto] items-center gap-x-3 border-t border-line-soft px-5 text-[13px] first-of-type:border-t-0 sm:grid-cols-[minmax(0,1fr)_120px_150px]"
                  >
                    <span role="cell" className="truncate font-medium text-ink" title={page.path}>
                      {page.path === "/" ? "/ (home page)" : shortenMiddle(page.path)}
                    </span>
                    <span role="cell" className="text-right font-semibold tabular-nums">
                      {page.answers}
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

/** Each tool's answer start for one question, so the team can see why it counted or not. */
function AnswerDetail({ question, brand }: { question: QuestionRow; brand: string }) {
  return (
    <div className="grid gap-3 border-t border-line-soft bg-surface-subtle px-5 py-4 min-[900px]:grid-cols-2">
      {AI_TOOL_IDS.map((tool) => {
        const verdict = question.tools[tool];
        const excerpt = question.excerpts[tool];
        return (
          <div key={tool} className="flex min-w-0 flex-col gap-1.5 rounded-lg border border-line bg-card p-3">
            <span className="flex items-center gap-2 text-xs font-semibold text-ink">
              <ToolLogo tool={tool} size={12} />
              {AI_TOOL_LABEL[tool]}
              <span className={cn("ml-auto font-medium", verdict === "yes" ? "text-tone-good-fg" : "text-ink-quiet")}>
                {verdict === "yes" ? `Names ${brand}` : verdict === "no" ? "Does not name you" : "Not checked"}
              </span>
            </span>
            <p className="line-clamp-6 text-xs leading-[18px] whitespace-pre-line text-ink-body">
              {excerpt ?? (verdict === "none" ? "This tool did not answer this question in the latest check." : "No answer text was kept for this check.")}
            </p>
          </div>
        );
      })}
    </div>
  );
}
