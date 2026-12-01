"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, Download, Lock, PencilLine, Unlock } from "lucide-react";
import { toast } from "sonner";
import { PeriodLink } from "@/components/layout/period-link";
import { Panel } from "@/components/data/panel";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { MonthlyReportView, ReportNotes } from "@/lib/data/reports";
import { formatDate, formatDateTime } from "@/lib/format";
import { finalizeReport, reopenReport, saveReportNotes } from "@/server/reports/actions";
import { REPORT_PAGES, ReportDocument, reportWording } from "./report-document";
import { reportFileName, useAutoPrint } from "./report-download";

const NOTE_FIELDS: { key: keyof ReportNotes; label: string; hint: string }[] = [
  { key: "highlights", label: "Highlights", hint: "What went well, one per line. Left empty, the report picks the clearest wins from the figures." },
  { key: "missed", label: "What didn't happen", hint: "Planned work that slipped, and why. One per line." },
  { key: "nextMonth", label: "What comes next", hint: "Priorities for the coming month. One per line." },
];

/** Admins and managers write the month's notes here; they appear in the report below. */
function NotesEditor({ view, onClose }: { view: MonthlyReportView; onClose: () => void }) {
  const router = useRouter();
  const [notes, setNotes] = useState(view.notes);
  const [saving, startSaving] = useTransition();
  const dirty = NOTE_FIELDS.some(({ key }) => notes[key] !== view.notes[key]);

  const save = () =>
    startSaving(async () => {
      const result = await saveReportNotes(view.month, notes);
      if (result.ok) {
        toast.success("Notes saved.");
        router.refresh();
        onClose();
      } else {
        toast.error(result.error);
      }
    });

  return (
    <Panel title="Report notes" description="Shown in the report below, and kept when the report is finalised." className="print:hidden" bodyClassName="flex flex-col gap-4">
      {NOTE_FIELDS.map(({ key, label, hint }) => (
        <label key={key} className="flex flex-col gap-1.5">
          <span className="text-sm font-semibold text-ink">{label}</span>
          <span className="text-xs text-ink-quiet">{hint}</span>
          <Textarea
            value={notes[key]}
            onChange={(event) => setNotes((current) => ({ ...current, [key]: event.target.value }))}
            rows={3}
            maxLength={5000}
          />
        </label>
      ))}
      <div className="flex gap-2">
        <Button size="lg" onClick={save} disabled={!dirty || saving}>
          {saving ? "Saving…" : "Save notes"}
        </Button>
        <Button size="lg" variant="outline" onClick={onClose} disabled={saving}>
          Cancel
        </Button>
      </div>
    </Panel>
  );
}

export function ReportView({ view }: { view: MonthlyReportView }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [editing, setEditing] = useState(false);
  const draft = view.status === "draft";
  const words = reportWording(view.data);
  const monthLabel = words.title;
  /** Any period other than one whole month: live figures, no notes or finalising. */
  const isPeriod = Boolean(view.data.periodLabel);
  const editable = view.canEdit && draft;
  useAutoPrint(monthLabel);

  /** The browser names the saved PDF after the page title. */
  const download = () => {
    const title = document.title;
    document.title = reportFileName(monthLabel);
    window.print();
    document.title = title;
  };

  const run = (action: () => Promise<{ ok: true } | { ok: false; error: string }>, success: string) =>
    startTransition(async () => {
      const result = await action();
      if (result.ok) {
        toast.success(success);
        router.refresh();
      } else {
        toast.error(result.error);
      }
    });

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 print:hidden">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <PeriodLink
            href="/reports"
            className="inline-flex h-8 items-center gap-1 rounded-lg pr-2.5 pl-1.5 text-[13px] font-medium text-ink-body hover:bg-muted"
          >
            <ChevronLeft aria-hidden className="size-4" />
            All reports
          </PeriodLink>
          <span aria-hidden className="h-5 w-px bg-input" />
          <h2 className="text-[15px] font-semibold text-ink">
            {words.kind} · {monthLabel}
          </h2>
          <span className="text-[13px] text-ink-quiet">
            {REPORT_PAGES} pages ·{" "}
            {isPeriod
              ? `${view.data.periodLabel}, live figures from ${formatDateTime(view.data.generatedAt)}`
              : draft
              ? `Draft, live figures from ${formatDateTime(view.data.generatedAt)}`
              : `Final since ${formatDate(view.finalizedAt ?? view.data.generatedAt)}`}
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          {editable ? (
            <>
              <Button variant="outline" onClick={() => setEditing((value) => !value)} aria-expanded={editing}>
                <PencilLine aria-hidden />
                Edit notes
              </Button>
              <Button variant="outline" onClick={() => run(() => finalizeReport(view.month), `${monthLabel} report finalised.`)} disabled={pending}>
                <Lock aria-hidden />
                {pending ? "Finalising…" : "Finalise"}
              </Button>
            </>
          ) : null}
          {view.canEdit && !draft ? (
            <Button variant="outline" onClick={() => run(() => reopenReport(view.month), "Report reopened as a draft.")} disabled={pending}>
              <Unlock aria-hidden />
              Reopen
            </Button>
          ) : null}
          <Button onClick={download} className="font-semibold">
            <Download aria-hidden />
            Download PDF
          </Button>
        </div>
      </div>
      {editable ? (
        <p className="-mt-3 text-xs text-ink-quiet print:hidden">
          Finalising freezes this month&rsquo;s figures and notes, so the report reads the same every time it is opened. You can reopen it later.
        </p>
      ) : null}

      {editing && editable ? <NotesEditor view={view} onClose={() => setEditing(false)} /> : null}

      <ReportDocument data={view.data} notes={view.notes} statusLabel={isPeriod ? "Live figures" : draft ? "Draft" : "Final"} />
    </>
  );
}
