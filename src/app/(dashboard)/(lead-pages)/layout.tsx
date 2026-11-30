import type { ReactNode } from "react";
import { unstable_rethrow } from "next/navigation";
import { LeadsProvider } from "@/features/leads/leads-store";
import { getLeads } from "@/lib/data/leads";
import type { Lead } from "@/lib/types";

/**
 * The pages that read leads (Overview, Leads, Revenue) share one read-only
 * leads store: website submissions tagged as leads. Only these pages load it;
 * the route group adds nothing to the URLs.
 */
export default async function LeadPagesLayout({ children }: { children: ReactNode }) {
  let leads: Lead[] = [];
  let error: string | null = null;
  try {
    leads = await getLeads();
  } catch (cause) {
    // A sign-in redirect must still happen; a database hiccup must not take these pages down.
    unstable_rethrow(cause);
    console.error("Leads could not be loaded:", cause instanceof Error ? cause.message : cause);
    error = "The database did not answer.";
  }

  return (
    <LeadsProvider initialLeads={leads} error={error}>
      {children}
    </LeadsProvider>
  );
}
