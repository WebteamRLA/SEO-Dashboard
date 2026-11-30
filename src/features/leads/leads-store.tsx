"use client";

import { createContext, use, useMemo, type ReactNode } from "react";
import type { Lead } from "@/lib/types";

interface LeadsStore {
  leads: Lead[];
  /** Why no leads could be loaded. */
  error: string | null;
  getLead: (id: string) => Lead | undefined;
}

const LeadsContext = createContext<LeadsStore | null>(null);

/**
 * Leads for the pages that show them (Overview, Leads, Revenue), loaded once
 * per visit: website submissions tagged as leads on the Submissions page.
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
  const store = useMemo<LeadsStore>(
    () => ({
      leads: initialLeads,
      error,
      getLead: (id) => initialLeads.find((lead) => lead.id === id),
    }),
    [initialLeads, error],
  );

  return <LeadsContext value={store}>{children}</LeadsContext>;
}

export function useLeads(): LeadsStore {
  const store = use(LeadsContext);
  if (!store) throw new Error("useLeads must be used inside LeadsProvider.");
  return store;
}
