"use client";

import { createContext, use, useCallback, useMemo, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { leadColumn } from "@/lib/domain/lead-columns";
import type { Lead } from "@/lib/types";
import { moveLead as saveLeadColumn, setSubmissionLead } from "@/server/submissions/actions";

interface LeadsStore {
  leads: Lead[];
  /** Why no leads could be loaded. */
  error: string | null;
  getLead: (id: string) => Lead | undefined;
  /** Moves a lead to another board column: shown at once, saved in the background. */
  moveLead: (id: string, columnId: string) => void;
  /** Takes a lead out of Leads (removes its lead tag). The submission itself stays. */
  deleteLead: (id: string) => void;
}

const LeadsContext = createContext<LeadsStore | null>(null);

/** A lead as it looks in `columnId`: the column and the stage group that comes with it. */
function inColumn(lead: Lead, columnId: string): Lead {
  if (!lead.submission) return lead;
  const column = leadColumn(columnId);
  return { ...lead, stage: lead.stage === "spam" ? "spam" : column.stage, submission: { ...lead.submission, columnId: column.id } };
}

/**
 * Leads for the pages that show them (Overview, Leads, Revenue), loaded once
 * per visit: website submissions tagged as leads on the Submissions page.
 * Moving a lead between board columns shows at once and is saved in the
 * background; a failed save puts the card back.
 */
export function LeadsProvider({
  initialLeads,
  error = null,
  children,
}: {
  initialLeads: Lead[];
  error?: string | null;
  children: ReactNode;
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [moved, setMoved] = useState<Record<string, string>>({});
  const [deleted, setDeleted] = useState<ReadonlySet<string>>(new Set());
  const [loaded, setLoaded] = useState(initialLeads);

  // Fresh data from the server replaces any local moves: it already includes the saved ones.
  if (initialLeads !== loaded) {
    setLoaded(initialLeads);
    setMoved({});
    setDeleted(new Set());
  }

  const leads = useMemo(
    () =>
      initialLeads
        .filter((lead) => !deleted.has(lead.id))
        .map((lead) => (moved[lead.id] ? inColumn(lead, moved[lead.id]!) : lead)),
    [initialLeads, moved, deleted],
  );

  const moveLead = useCallback(
    (id: string, columnId: string) => {
      const lead = leads.find((entry) => entry.id === id);
      if (!lead || lead.submission?.columnId === columnId) return;
      const previous = lead.submission?.columnId ?? null;
      setMoved((current) => ({ ...current, [id]: columnId }));
      startTransition(async () => {
        const result = await saveLeadColumn(id, columnId);
        if (!result.ok) {
          setMoved((current) => {
            const next = { ...current };
            if (previous) next[id] = previous;
            else delete next[id];
            return next;
          });
          toast.error(result.error);
          return;
        }
        toast.success(`${lead.name} moved to ${leadColumn(columnId).name}`);
        router.refresh();
      });
    },
    [leads, router],
  );

  const deleteLead = useCallback(
    (id: string) => {
      const lead = leads.find((entry) => entry.id === id);
      if (!lead) return;
      setDeleted((current) => new Set(current).add(id));
      startTransition(async () => {
        const result = await setSubmissionLead(id, false);
        if (!result.ok) {
          setDeleted((current) => {
            const next = new Set(current);
            next.delete(id);
            return next;
          });
          toast.error(result.error);
          return;
        }
        toast.success(`${lead.name} deleted from Leads. The submission is still on the Submissions page.`);
        router.refresh();
      });
    },
    [leads, router],
  );

  const store = useMemo<LeadsStore>(
    () => ({
      leads,
      error,
      getLead: (id) => leads.find((lead) => lead.id === id),
      moveLead,
      deleteLead,
    }),
    [leads, error, moveLead, deleteLead],
  );

  return <LeadsContext value={store}>{children}</LeadsContext>;
}

export function useLeads(): LeadsStore {
  const store = use(LeadsContext);
  if (!store) throw new Error("useLeads must be used inside LeadsProvider.");
  return store;
}
