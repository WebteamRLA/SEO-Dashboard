/**
 * Shapes for the Broken Link Agent. Pure types, safe to import from client code.
 */

export type LinkKind = "internal" | "external";

/** What one request to a link target came back with. */
export interface LinkCheck {
  /** HTTP status of the final answer; 0 when there was none. */
  status: number;
  /** Why there was no answer: the domain does not exist, it took too long, or anything else. */
  failure: "dns" | "timeout" | "network" | null;
}

/**
 * "broken": the link certainly leads nowhere. "unchecked": the site would not
 * say (blocked the checker, rate limited, timed out); never reported as broken.
 */
export type LinkVerdict = { verdict: "ok" } | { verdict: "unchecked" } | { verdict: "broken"; status: number; problem: string };

export type FindingState = "open" | "sent" | "dismissed" | "fixed";

/** What one run stores in AgentRun.result. */
export interface BrokenLinkRunResult {
  /** Pages listed in the sitemap. */
  pagesInSitemap: number;
  /** Pages read this run (loaded as HTML). Their links were checked. */
  pagesRead: number;
  /** Distinct links to this site's pages that were checked. */
  internalChecked: number;
  /** Distinct links to other sites that were checked. */
  externalChecked: number;
  /** Links whose site would not answer the check (blocked, rate limited, too slow). Not counted as broken. */
  notChecked: number;
  /** Broken links on the pages read, new or not. */
  found: number;
  /** Broken links seen for the first time (or back after being fixed). */
  newFound: number;
  /** Findings this run confirmed are gone. */
  fixed: number;
  /** Every sitemap page was read and every link checked. */
  complete: boolean;
  /** The pages read, so the next run starts with the ones this run missed. */
  readPages: string[];
}
