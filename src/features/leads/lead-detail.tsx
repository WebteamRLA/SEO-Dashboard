"use client";

import { PeriodLink } from "@/components/layout/period-link";
import type { ReactNode } from "react";
import { ChevronLeft } from "lucide-react";
import { EmptyState } from "@/components/data/empty-state";
import { Panel } from "@/components/data/panel";
import { PageBody, PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/format";
import type { Lead, SubmissionField } from "@/lib/types";
import { MoveLeadMenu, SourceIcon } from "./lead-ui";
import { useLeads } from "./leads-store";
import { visitSourceItems } from "./visit-source-items";

export function Fields({ items }: { items: readonly { label: string; value: ReactNode }[] }) {
  return (
    <dl className="grid gap-x-5 gap-y-3.5 sm:grid-cols-2">
      {items.map((item) => (
        <div key={item.label} className="flex min-w-0 flex-col gap-0.5">
          <dt className="text-xs text-ink-quiet">{item.label}</dt>
          <dd className="text-sm [overflow-wrap:anywhere] text-ink">{item.value || "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The design's back button: a quiet chevron link above the page content. */
function BackLink() {
  return (
    <PeriodLink
      href="/leads"
      className="-ml-1.5 inline-flex h-8 w-fit items-center gap-1 rounded-lg pr-2.5 pl-1.5 text-[13px] font-medium text-ink-body outline-none hover:bg-[#F1F3F5] focus-visible:ring-2 focus-visible:ring-ring"
    >
      <ChevronLeft className="size-4" aria-hidden />
      All leads
    </PeriodLink>
  );
}

/** Every answer on a website form, label above value, in form order. */
export function AnswerList({ fields }: { fields: readonly SubmissionField[] }) {
  if (fields.length === 0) return <p className="text-sm text-ink-quiet">No answers recorded.</p>;
  return (
    <dl className="flex flex-col gap-3.5">
      {fields.map((field, index) => (
        <div key={`${field.label}-${index}`} className="flex min-w-0 flex-col gap-0.5">
          <dt className="text-xs text-ink-quiet">{field.label}</dt>
          <dd className="text-sm whitespace-pre-wrap [overflow-wrap:anywhere] text-ink">{field.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function ExternalText({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
      {children}
    </a>
  );
}

/** A website as typed on the card, made into a link when it looks like one. */
export function websiteLink(website: string | null): ReactNode {
  if (!website) return null;
  const href = /^https?:\/\//i.test(website) ? website : /^[\w-]+(\.[\w-]+)+/.test(website) ? `https://${website}` : null;
  return href ? <ExternalText href={href}>{website}</ExternalText> : website;
}

export function emailLink(email: string | null): ReactNode {
  if (!email) return null;
  return /^[^\s@,]+@[^\s@,]+$/.test(email) ? <a href={`mailto:${email}`} className="text-primary hover:underline">{email}</a> : email;
}

/** A lead's activity, newest first, as a timeline. */
export function ActivityList({ activity }: { activity: Lead["activity"] }) {
  return (
    <ol className="flex flex-col">
      {[...activity]
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((entry, index, all) => (
          <li key={entry.id} className="relative flex flex-col gap-px pb-3.5 pl-5 last:pb-0">
            <span aria-hidden className="absolute top-1.5 left-[3px] size-2 rounded-full bg-bar-muted" />
            {index < all.length - 1 ? <span aria-hidden className="absolute top-4 bottom-0 left-1.5 w-0.5 bg-line" /> : null}
            <p className="text-sm text-ink">{entry.description}</p>
            <p className="text-xs text-ink-quiet">
              {entry.actorName ?? "System"} · {formatDateTime(entry.createdAt)}
            </p>
          </li>
        ))}
    </ol>
  );
}

/**
 * One lead: a website submission tagged as a lead, read-only. Everything here
 * comes from the form; the tag is set on the Submissions page.
 */
export function LeadDetail({ leadId }: { leadId: string }) {
  const { getLead, moveLead } = useLeads();
  const lead = getLead(leadId);

  if (!lead) {
    return (
      <PageBody>
        <EmptyState
          title="Lead not found"
          description="This submission is no longer tagged as a lead, or it was removed."
          action={
            <Button variant="outline" asChild>
              <PeriodLink href="/leads">Back to all leads</PeriodLink>
            </Button>
          }
        />
      </PageBody>
    );
  }

  return (
    <PageBody>
      <PageHeader title={lead.name} description={lead.company || undefined} />
      <div className="flex flex-col gap-4">
        <BackLink />
        <div className="flex flex-wrap items-start justify-between gap-3">
          {/* The visible name repeats the screen-reader page heading above. */}
          <div aria-hidden className="flex min-w-0 flex-col gap-1.5">
            <p className="text-xl leading-tight font-semibold text-ink [overflow-wrap:anywhere]">{lead.name}</p>
            <p className="text-sm text-ink-quiet">
              {lead.formName ?? "Website form"}
              {lead.submittedAt ? ` · ${formatDateTime(lead.submittedAt)}` : ""}
            </p>
          </div>
          {lead.submission ? (
            <MoveLeadMenu
              leadName={lead.name}
              columnId={lead.submission.columnId}
              onMove={(columnId) => moveLead(lead.id, columnId)}
            />
          ) : null}
        </div>
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <div className="flex flex-col gap-6">
          <Panel title="Contact information">
            <Fields
              items={[
                { label: "Name", value: lead.name },
                { label: "Company", value: lead.company },
                { label: "Email", value: emailLink(lead.email) },
                { label: "Phone", value: lead.phone },
              ]}
            />
          </Panel>
          <Panel title="Message">
            {lead.message ? (
              <p className="rounded-lg bg-[#F9FAFB] px-3.5 py-3 text-sm leading-[1.55] whitespace-pre-wrap text-ink">{lead.message}</p>
            ) : (
              <p className="text-sm text-ink-quiet">No message on the form.</p>
            )}
          </Panel>
          <Panel title="Where they came from">
            <Fields
              items={[
                {
                  label: "Source",
                  value: (
                    <span className="flex items-center gap-2">
                      <SourceIcon source={lead.attribution.source} />
                      {lead.attribution.source}
                    </span>
                  ),
                },
                { label: "How they heard", value: lead.attribution.heardFrom },
                { label: "Sent from", value: websiteLink(lead.pageUrl) },
                {
                  label: "Tagged as lead",
                  value: lead.submission?.taggedBy
                    ? `${lead.submission.taggedBy}${lead.submission.taggedAt ? ` · ${formatDateTime(lead.submission.taggedAt)}` : ""}`
                    : null,
                },
                ...(lead.origin === "website-form" ? visitSourceItems(lead.attribution.visit) : []),
              ]}
            />
          </Panel>
        </div>
        <Panel title="All answers" description="Everything sent on the form">
          <AnswerList fields={lead.submission?.fields ?? []} />
        </Panel>
      </div>
    </PageBody>
  );
}
