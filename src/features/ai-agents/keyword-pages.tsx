"use client";

import { useDeferredValue, useMemo, useState, useTransition } from "react";
import { Check, X } from "lucide-react";
import { DataTable, type Column } from "@/components/data/data-table";
import { ExternalLink } from "@/components/data/external-link";
import { Panel } from "@/components/data/panel";
import { SearchInput } from "@/components/data/search-input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { displayUrl } from "@/features/ai-agents/urls";
import type { PageRow } from "@/lib/data/page-agents";
import { analyzeKeywords, type KeywordAnalysis } from "@/lib/domain/keyword-density";
import { formatNumber } from "@/lib/format";
import { getPageKeywords, type PageKeywords } from "@/server/agents/page-agents/actions";

/** The Keyword Density Agent's page list, one page's keywords, and the check for pasted text. */

const GROUPS = [
  { size: 1, title: "Words" },
  { size: 2, title: "Two-word phrases" },
  { size: 3, title: "Three-word phrases" },
] as const;

function TermLists({ terms }: { terms: KeywordAnalysis["terms"] }) {
  return (
    <div className="grid gap-5 sm:grid-cols-3">
      {GROUPS.map(({ size, title }) => (
        <section key={size} className="flex min-w-0 flex-col gap-2">
          <h4 className="text-xs font-semibold text-ink-quiet">{title}</h4>
          {terms[size].length === 0 ? (
            <p className="text-[13px] text-ink-quiet">None used more than once</p>
          ) : (
            <ol className="flex flex-col divide-y divide-line-soft text-[13px]">
              {terms[size].slice(0, 10).map((term) => (
                <li key={term.phrase} className="flex items-baseline justify-between gap-2 py-1.5">
                  <span className="min-w-0 break-words text-ink">{term.phrase}</span>
                  <span className="shrink-0 text-xs whitespace-nowrap text-ink-quiet tabular-nums">
                    {formatNumber(term.count)}× · {term.density}%
                  </span>
                </li>
              ))}
            </ol>
          )}
        </section>
      ))}
    </div>
  );
}

function Used({ label, used }: { label: string; used: boolean }) {
  const Icon = used ? Check : X;
  return (
    <span className={used ? "inline-flex items-center gap-1 text-tone-good-fg" : "inline-flex items-center gap-1 text-tone-critical-fg"}>
      <Icon className="size-3.5" aria-hidden />
      {label}
      <span className="sr-only">{used ? ": used" : ": not used"}</span>
    </span>
  );
}

export function KeywordPages({ pages }: { pages: PageRow[] }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<PageRow | null>(null);
  const [detail, setDetail] = useState<PageKeywords | null>(null);
  const [failed, setFailed] = useState(false);
  const [, startTransition] = useTransition();

  function show(page: PageRow) {
    setOpen(page);
    setDetail(null);
    setFailed(false);
    startTransition(async () => {
      const result = await getPageKeywords(page.url).catch(() => null);
      setDetail(result);
      setFailed(result === null);
    });
  }

  const needle = query.trim().toLowerCase();
  const rows = needle ? pages.filter((page) => `${page.url} ${page.title ?? ""} ${page.focus?.query ?? ""}`.toLowerCase().includes(needle)) : pages;

  const columns = useMemo<Column<PageRow>[]>(
    () => [
      {
        id: "page",
        header: "Page",
        sortValue: (row) => displayUrl(row.url),
        cell: (row) => (
          <span className="block max-w-[280px] truncate text-[13px] font-medium text-ink" title={row.title ?? undefined}>
            {displayUrl(row.url)}
          </span>
        ),
      },
      { id: "words", header: "Words", align: "right", sortValue: (row) => row.wordCount, cell: (row) => formatNumber(row.wordCount) },
      {
        id: "top",
        header: "Most used phrase",
        hideBelow: "md",
        cell: (row) =>
          row.topTerm ? (
            <span className="text-[13px] text-ink-body">
              {row.topTerm.phrase} <span className="text-xs whitespace-nowrap text-ink-quiet">{row.topTerm.density}%</span>
            </span>
          ) : (
            "—"
          ),
      },
      {
        id: "focus",
        header: "Main Google search",
        sortValue: (row) => row.focus?.impressions ?? null,
        cell: (row) =>
          row.focus ? (
            <span className="flex flex-col gap-0.5">
              <span className="text-[13px] text-ink">{row.focus.query}</span>
              <span className="flex flex-wrap gap-x-2.5 text-xs">
                <Used label="Title" used={row.focus.inTitle} />
                <Used label="H1" used={row.focus.inH1} />
                <Used label="Text" used={row.focus.inText} />
              </span>
            </span>
          ) : (
            <span className="text-xs text-ink-quiet">Too few searches</span>
          ),
      },
      {
        id: "position",
        header: "Position",
        align: "right",
        hideBelow: "sm",
        sortValue: (row) => row.focus?.position ?? null,
        cell: (row) => (row.focus ? row.focus.position.toFixed(1) : "—"),
      },
    ],
    [],
  );

  const focus = detail?.focus;
  return (
    <>
      <Panel
        title="Keywords by page"
        description="Open a page to see the words and phrases it uses most."
        flush
        toolbar={<SearchInput value={query} onChange={setQuery} placeholder="Search pages or searches" />}
      >
        <DataTable
          caption="Keywords by page"
          columns={columns}
          rows={rows}
          getRowId={(row) => row.url}
          onRowClick={show}
          defaultSort={{ columnId: "focus", direction: "desc" }}
          pageSize={15}
          emptyTitle={pages.length === 0 ? "No pages yet" : "No pages match"}
          emptyDescription={pages.length === 0 ? "Pages appear here after the agent's first run." : "Try a different search."}
          bare
        />
      </Panel>

      <Dialog open={open !== null} onOpenChange={(next) => !next && setOpen(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{open?.title ?? (open ? displayUrl(open.url) : "")}</DialogTitle>
            <DialogDescription>{open ? <ExternalLink href={open.url}>{displayUrl(open.url)}</ExternalLink> : null}</DialogDescription>
          </DialogHeader>
          {detail ? (
            <div className="flex flex-col gap-5">
              <p className="text-[13px] text-ink-body">
                {formatNumber(detail.wordCount)} words.{" "}
                {focus
                  ? `Main Google search: "${focus.query}" at position ${focus.position.toFixed(1)}, shown ${formatNumber(focus.impressions)} times with ${formatNumber(focus.clicks)} clicks in 28 days. The exact phrase appears ${formatNumber(focus.count)} times (${focus.density}%).`
                  : "It shows up in too few Google searches to have a main one."}
              </p>
              <TermLists terms={detail.terms} />
            </div>
          ) : (
            <p className="py-6 text-[13px] text-ink-quiet" aria-live="polite">
              {failed ? "This page's keywords could not be loaded. Close this and try again." : "Loading…"}
            </p>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Counts pasted text in the browser; nothing is sent or saved. */
export function KeywordTextCheck() {
  const [text, setText] = useState("");
  const deferred = useDeferredValue(text);
  const analysis = useMemo(() => analyzeKeywords(deferred, 10), [deferred]);
  return (
    <Panel
      title="Check your own text"
      description="Paste a draft to see its words and phrases before it goes live. The text stays in your browser."
      bodyClassName="flex flex-col gap-5"
    >
      <Textarea
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder="Paste your text here"
        aria-label="Text to check"
        className="max-h-72 min-h-32 text-sm"
      />
      {analysis.wordCount > 0 ? (
        <div className="flex flex-col gap-4">
          <p className="text-[13px] font-medium text-ink">{formatNumber(analysis.wordCount)} words</p>
          <TermLists terms={analysis.terms} />
        </div>
      ) : null}
    </Panel>
  );
}
