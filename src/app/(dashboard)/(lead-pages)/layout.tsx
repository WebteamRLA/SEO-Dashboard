import type { ReactNode } from "react";
import { unstable_rethrow } from "next/navigation";
import { LeadFiltersProvider } from "@/features/leads/lead-filters";
import { LeadsProvider } from "@/features/leads/leads-store";
import { getLeads } from "@/lib/data/leads";
import type { Lead } from "@/lib/types";
import { requireSessionUser } from "@/server/auth/session";
import { pullLeadColumns } from "@/server/teamwork/lead-cards";

/**
 * The pages that read leads (Overview, Leads, Revenue) share one read-only
 * leads store: website submissions tagged as leads, with each lead's column
 * brought up to date from its Teamwork card. Only these pages load it;
 * the route group adds nothing to the URLs. The Leads filters live here too,
 * so List and Pipeline keep the same filters when switching between them.
 */
export default async function LeadPagesLayout({ children }: { children: ReactNode }) {
  let leads: Lead[] = [];
  let error: string | null = null;
  try {
    await requireSessionUser();
    // Moves made on the Teamwork board first, so the leads below include them.
    await pullLeadColumns().catch((cause: unknown) =>
      console.warn("Teamwork columns not read:", cause instanceof Error ? cause.message : cause),
    );
    leads = await getLeads();
  } catch (cause) {
    // A sign-in redirect must still happen; a database hiccup must not take these pages down.
    unstable_rethrow(cause);
    console.error("Leads could not be loaded:", cause instanceof Error ? cause.message : cause);
    error = "The database did not answer.";
  }

  return (
    <LeadsProvider initialLeads={leads} error={error}>
      <LeadFiltersProvider>{children}</LeadFiltersProvider>
    </LeadsProvider>
  );
}
