"use client";

import { useMemo, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ChevronRight, FileInput, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { RankedBars } from "@/components/charts/ranked-bars";
import { DataTable, type Column } from "@/components/data/data-table";
import { EmptyState } from "@/components/data/empty-state";
import { ALL, FilterSelect } from "@/components/data/filter-select";
import { MetricCard, MetricGrid } from "@/components/data/metric-card";
import { Panel } from "@/components/data/panel";
import { SearchInput } from "@/components/data/search-input";
import { PageBody, PageHeader } from "@/components/layout/page-header";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { isWithin, type DateRange } from "@/lib/date-range";
import { formatDate, formatDateTime } from "@/lib/format";
import type { FormSubmission } from "@/lib/types";
import { emailLink, Fields, websiteLink } from "@/features/leads/lead-detail";
import { ACTIVE_FILTER_CLASS, ClearFiltersButton, plural, ToolbarTextButton } from "@/features/leads/lead-ui";
import { setSubmissionStatus, type SubmissionStatus } from "@/server/submissions/actions";
import { cn } from "@/lib/utils";

const LEAD_FILTER = [
  { value: "lead", label: "Leads" },
  { value: "none", label: "Not leads" },
  { value: "spam", label: "Spam" },
];

const STATUS_OPTIONS: { value: SubmissionStatus; label: string }[] = [
  { value: "none", label: "Not a lead" },
  { value: "lead", label: "Lead" },
  { value: "spam", label: "Spam" },
];

/** What a submission is now: a lead wins over the spam flag. */
const savedStatus = (submission: FormSubmission): SubmissionStatus =>
  submission.isLead ? "lead" : submission.spam ? "spam" : "none";

/** Lead, spam or neither. Shows the new choice at once and rolls back on failure. */
function useSubmissionStatus() {
  const router = useRouter();
  const [overrides, setOverrides] = useState<Record<string, SubmissionStatus>>({});
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [, startTransition] = useTransition();

  const statusOf = (submission: FormSubmission) => overrides[submission.id] ?? savedStatus(submission);

  function change(submission: FormSubmission, next: SubmissionStatus) {
    const before = statusOf(submission);
    if (next === before) return;
    setOverrides((current) => ({ ...current, [submission.id]: next }));
    setBusy((current) => ({ ...current, [submission.id]: true }));
    startTransition(async () => {
      const result = await setSubmissionStatus(submission.id, next);
      setBusy((current) => ({ ...current, [submission.id]: false }));
      if (!result.ok) {
        setOverrides((current) => ({ ...current, [submission.id]: before }));
        toast.error(result.error);
        return;
      }
      const who = sender(submission);
      const leftLeads = before === "lead" ? " and removed from Leads and Teamwork" : "";
      if (result.warning) toast.warning(result.warning);
      else if (next === "lead") toast.success(`${who} added to Leads and to the Teamwork Pipeline board`);
      else if (next === "spam") toast.success(`${who} marked as spam${leftLeads}. Find it again with "Show spam".`);
      else toast.success(before === "lead" ? `${who} removed from Leads and Teamwork` : `${who} is no longer marked as spam`);
      router.refresh();
    });
  }

  return {
    statusOf,
    isLead: (submission: FormSubmission) => statusOf(submission) === "lead",
    isBusy: (submission: FormSubmission) => busy[submission.id] === true,
    change,
  };
}

const STATUS_STYLE: Record<SubmissionStatus, string> = {
  none: "text-ink-body",
  lead: "border-[var(--tile-green)] bg-tone-good-bg text-tone-good-fg",
  spam: "border-[#FECACA] bg-tone-critical-bg text-tone-critical-fg",
};

/** The dropdown in the Lead column and the drawer: Not a lead, Lead or Spam. */
function StatusSelect({
  submission,
  tagging,
  className,
}: {
  submission: FormSubmission;
  tagging: ReturnType<typeof useSubmissionStatus>;
  className?: string;
}) {
  const status = tagging.statusOf(submission);
  return (
    // The row opens the drawer on click; choosing here must not.
    <span onClick={(event) => event.stopPropagation()} className="inline-flex">
      <Select value={status} onValueChange={(value) => tagging.change(submission, value as SubmissionStatus)} disabled={tagging.isBusy(submission)}>
        <SelectTrigger
          size="sm"
          aria-label={`${sender(submission)}: lead or spam`}
          className={cn("h-8 min-w-[124px] gap-1.5 font-medium", STATUS_STYLE[status], className)}
        >
          {tagging.isBusy(submission) ? <Loader2 aria-hidden className="size-3.5 animate-spin" /> : null}
          <SelectValue />
        </SelectTrigger>
        <SelectContent align="end">
          {STATUS_OPTIONS.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </span>
  );
}

/** Who sent it: their name, else their email, else the form's own number. */
function sender(submission: FormSubmission): string {
  return submission.name ?? submission.email ?? "No name given";
}

/** The page path without the site, for a compact column. */
function pagePath(url: string | null): string | null {
  if (!url) return null;
  try {
    const { pathname } = new URL(url);
    return pathname === "/" ? "Home page" : pathname;
  } catch {
    return url;
  }
}

function matches(submission: FormSubmission, query: string): boolean {
  if (!query) return true;
  const haystack = [submission.name, submission.email, submission.phone, submission.message, submission.formName]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return haystack.includes(query);
}

function columns(
  open: (submission: FormSubmission) => void,
  tagging: ReturnType<typeof useSubmissionStatus>,
): Column<FormSubmission>[] {
  return [
    {
      id: "name",
      header: "Name",
      sortValue: (submission) => sender(submission),
      cell: (submission) => (
        <div className="flex max-w-[280px] min-w-[140px] flex-col items-start leading-[1.35] sm:min-w-[200px]">
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              open(submission);
            }}
            className="max-w-full truncate rounded-sm text-left text-sm font-medium text-ink outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
          >
            {sender(submission)}
          </button>
          {submission.name && submission.email ? (
            <span className="max-w-full truncate text-xs text-ink-quiet">{submission.email}</span>
          ) : null}
        </div>
      ),
    },
    {
      id: "form",
      header: "Form",
      sortValue: (submission) => submission.formName,
      cell: (submission) => <span className="block max-w-[200px] truncate text-ink-body">{submission.formName}</span>,
    },
    {
      id: "message",
      header: "Message",
      hideBelow: "lg",
      cell: (submission) => (
        <span className="line-clamp-2 block max-w-[320px] text-ink-body" title={submission.message ?? undefined}>
          {submission.message ?? "—"}
        </span>
      ),
    },
    {
      id: "page",
      header: "Sent from",
      hideBelow: "xl",
      sortValue: (submission) => submission.pageUrl,
      cell: (submission) => (
        <span className="block max-w-[200px] truncate text-ink-body" title={submission.pageUrl ?? undefined}>
          {pagePath(submission.pageUrl) ?? "—"}
        </span>
      ),
    },
    {
      id: "submitted",
      header: "Submitted",
      hideBelow: "sm",
      sortValue: (submission) => submission.submittedAt,
      cell: (submission) => (
        <span className="tabular-nums">{submission.submittedAt ? formatDate(submission.submittedAt) : "No date"}</span>
      ),
    },
    {
      id: "lead",
      header: "Lead",
      sortValue: (submission) => ({ lead: 2, none: 1, spam: 0 })[tagging.statusOf(submission)],
      cell: (submission) => <StatusSelect submission={submission} tagging={tagging} />,
    },
    {
      id: "open",
      header: "Open submission",
      srOnlyHeader: true,
      width: "2.5rem",
      align: "right",
      cell: () => <ChevronRight className="ml-auto size-4 text-[#9ca3af]" aria-hidden />,
    },
  ];
}

/**
 * Every form sent from the website, whatever the form: contact, quote,
 * newsletter. Follows the topbar date range. Spam stays hidden unless asked for.
 */
export function SubmissionsView({
  submissions,
  range,
  periodText,
}: {
  submissions: FormSubmission[];
  range: DateRange;
  periodText: string;
}) {
  const [search, setSearch] = useState("");
  const [form, setForm] = useState(ALL);
  const [leadFilter, setLeadFilter] = useState(ALL);
  const tagging = useSubmissionStatus();
  const [showSpam, setShowSpam] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const inPeriod = useMemo(
    () => submissions.filter((submission) => isWithin(submission.submittedAt, range)),
    [submissions, range],
  );
  const genuine = useMemo(
    () => inPeriod.filter((submission) => tagging.statusOf(submission) !== "spam"),
    // `tagging` changes every render; its answers only change with the overrides it holds.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [inPeriod, tagging.statusOf],
  );
  const spamCount = inPeriod.length - genuine.length;

  const formOptions = useMemo(
    () =>
      [...new Set(submissions.map((submission) => submission.formName))]
        .sort((a, b) => a.localeCompare(b))
        .map((name) => ({ value: name, label: name })),
    [submissions],
  );

  const byForm = useMemo(() => {
    const counts = new Map<string, number>();
    for (const submission of genuine) counts.set(submission.formName, (counts.get(submission.formName) ?? 0) + 1);
    return [...counts]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([label, value]) => ({ label, value }));
  }, [genuine]);

  const query = search.trim().toLowerCase();
  const rows = useMemo(
    () =>
      (showSpam || leadFilter === "spam" ? inPeriod : genuine).filter(
        (submission) =>
          (form === ALL || submission.formName === form) &&
          (leadFilter === ALL || tagging.statusOf(submission) === leadFilter) &&
          matches(submission, query),
      ),
    // `tagging` changes every render; its answers only change with the overrides it holds.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [inPeriod, genuine, showSpam, form, leadFilter, query, tagging.statusOf],
  );

  const filtered = query !== "" || form !== ALL || leadFilter !== ALL;
  function clearFilters() {
    setSearch("");
    setForm(ALL);
    setLeadFilter(ALL);
  }

  const taggedCount = genuine.filter((submission) => tagging.isLead(submission)).length;
  const opened = openId ? submissions.find((submission) => submission.id === openId) ?? null : null;
  const tableColumns = columns((submission) => setOpenId(submission.id), tagging);

  return (
    <PageBody>
      <PageHeader title="Submissions" description="Every form sent from the website" />
      <MetricGrid>
        <MetricCard
          tone="green"
          label="Submissions"
          value={genuine.length.toLocaleString("en-US")}
          detail="Sent in this period, spam left out"
        />
        <MetricCard
          tone="blue"
          label="Forms used"
          value={byForm.length.toLocaleString("en-US")}
          detail={byForm[0] ? `Most used: ${byForm[0].label}` : "No forms sent yet"}
        />
        <MetricCard
          tone="amber"
          label="Tagged as leads"
          value={taggedCount.toLocaleString("en-US")}
          detail="Shown in the Leads section"
        />
        <MetricCard label="Spam" value={spamCount.toLocaleString("en-US")} detail="Caught and hidden" />
      </MetricGrid>

      <Panel id="submissions-by-form" title="Submissions by form" description={`Spam left out · ${periodText}`}>
        {byForm.length === 0 ? (
          <p className="py-2 text-[13px] text-ink-quiet">No submissions in this period.</p>
        ) : (
          <RankedBars label="Submissions by form" rows={byForm} labelWidth={160} />
        )}
      </Panel>

      <Panel
        id="all-submissions"
        title="All submissions"
        description={`Newest first · ${periodText}`}
        flush
        toolbar={
          <div className="flex flex-col flex-wrap gap-2 sm:flex-row sm:items-center">
            <SearchInput value={search} onChange={setSearch} placeholder="Search name, email or message" />
            <FilterSelect
              label="Filter by form"
              allLabel="All forms"
              value={form}
              options={formOptions}
              onChange={setForm}
              className={form !== ALL ? ACTIVE_FILTER_CLASS : undefined}
            />
            <FilterSelect
              label="Filter by lead or spam"
              allLabel="All"
              value={leadFilter}
              options={LEAD_FILTER}
              onChange={setLeadFilter}
              className={leadFilter !== ALL ? ACTIVE_FILTER_CLASS : undefined}
            />
            {filtered ? <ClearFiltersButton onClick={clearFilters} /> : null}
            <div className="flex items-center gap-3 text-xs text-ink-quiet sm:ml-auto">
              {spamCount > 0 ? (
                <ToolbarTextButton onClick={() => setShowSpam((value) => !value)}>
                  {showSpam ? `Hide spam (${spamCount})` : `Show spam (${spamCount})`}
                </ToolbarTextButton>
              ) : null}
              <span>{plural(rows.length, "submission")}</span>
            </div>
          </div>
        }
      >
        {submissions.length === 0 ? (
          <EmptyState
            icon={FileInput}
            title="No submissions yet"
            description="Website form submissions will show here once the website starts sending them to the dashboard."
          />
        ) : (
          <DataTable
            caption="Website form submissions"
            columns={tableColumns}
            rows={rows}
            getRowId={(submission) => submission.id}
            onRowClick={(submission) => setOpenId(submission.id)}
            defaultSort={{ columnId: "submitted", direction: "desc" }}
            emptyTitle={filtered ? "No submissions match" : "No submissions in this period"}
            emptyDescription={
              filtered ? "Try a different search, or clear a filter." : "Pick a longer period in the date range at the top."
            }
            bare
            footerSummary
          />
        )}
      </Panel>

      <SubmissionDrawer submission={opened} tagging={tagging} onClose={() => setOpenId(null)} />
    </PageBody>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 border-t border-border px-6 py-5">
      <h3 className="text-xs font-semibold tracking-wide text-ink-quiet uppercase">{title}</h3>
      {children}
    </section>
  );
}

/** One submission's answers, in a panel from the right, like a lead. */
function SubmissionDrawer({
  submission,
  tagging,
  onClose,
}: {
  submission: FormSubmission | null;
  tagging: ReturnType<typeof useSubmissionStatus>;
  onClose: () => void;
}) {
  return (
    <Sheet open={Boolean(submission)} onOpenChange={(open) => (open ? null : onClose())}>
      <SheetContent
        side="right"
        overlayClassName="bg-black/15 supports-backdrop-filter:backdrop-blur-none"
        className="gap-0 overflow-y-auto p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-[520px]"
      >
        {submission ? (
          <>
            <header className="flex flex-col gap-2.5 px-6 pt-6 pr-14 pb-5">
              <div className="flex min-w-0 flex-col gap-1">
                <SheetTitle className="text-xl leading-tight font-semibold text-ink [overflow-wrap:anywhere]">
                  {sender(submission)}
                </SheetTitle>
                <SheetDescription className="text-sm text-ink-quiet">
                  {submission.formName}
                  {submission.submittedAt ? ` · ${formatDateTime(submission.submittedAt)}` : ""}
                </SheetDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <StatusSelect submission={submission} tagging={tagging} />
              </div>
            </header>

            <Section title="Contact">
              <Fields
                items={[
                  { label: "Name", value: submission.name },
                  { label: "Email", value: emailLink(submission.email) },
                  { label: "Phone", value: submission.phone },
                  { label: "Sent from", value: websiteLink(submission.pageUrl) },
                ]}
              />
            </Section>

            {submission.message ? (
              <Section title="Message">
                <p className="rounded-lg bg-[#F9FAFB] px-3.5 py-3 text-sm leading-[1.55] whitespace-pre-wrap text-ink">
                  {submission.message}
                </p>
              </Section>
            ) : null}

            <Section title="All answers">
              {submission.fields.length === 0 ? (
                <p className="text-sm text-ink-quiet">No answers recorded.</p>
              ) : (
                <dl className="flex flex-col gap-3.5">
                  {submission.fields.map((field, index) => (
                    <div key={`${field.label}-${index}`} className="flex min-w-0 flex-col gap-0.5">
                      <dt className="text-xs text-ink-quiet">{field.label}</dt>
                      <dd className="text-sm whitespace-pre-wrap [overflow-wrap:anywhere] text-ink">{field.value}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </Section>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
