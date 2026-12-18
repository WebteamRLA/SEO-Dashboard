import type { FindingState, LinkKind, LinkVerdict } from "./types";

/**
 * How one run changes the stored findings. Pure and tested; run.ts writes the
 * outcome. The team's review must survive every run:
 * - a dismissed finding stays dismissed, even while the link is still there;
 * - a finding sent to Tasks stays "sent" until the link is gone or works;
 * - a finding is fixed only when its page was read this run and the link is
 *   off the page or answered fine. A page not read, or a link the site would
 *   not answer for, says nothing, so the finding is left as it is;
 * - a fixed link that breaks again opens again.
 */

export interface StoredFinding {
  id: string;
  sourceUrl: string;
  targetUrl: string;
  state: FindingState;
}

export interface RunObservations {
  /** Pages read this run, each with every link found on it. */
  linksByPage: ReadonlyMap<string, ReadonlySet<string>>;
  /** Verdict per link target this run checked. Targets missing here were not reached in time. */
  verdicts: ReadonlyMap<string, LinkVerdict>;
  kindOf: (target: string) => LinkKind;
  /** The suggested fix for a broken internal target, or null. */
  suggest: (target: string) => string | null;
}

export interface NewFinding {
  sourceUrl: string;
  targetUrl: string;
  kind: LinkKind;
  statusCode: number;
  problem: string;
  suggestion: string | null;
}

export interface Reconciled {
  create: NewFinding[];
  /** Still broken: refresh the status and last-seen date. `reopen` when it had been fixed. */
  seen: { id: string; statusCode: number; problem: string; suggestion: string | null; reopen: boolean }[];
  /** Ids now fixed. */
  fixed: string[];
}

const key = (source: string, target: string) => `${source}\n${target}`;

export function reconcile(stored: readonly StoredFinding[], run: RunObservations): Reconciled {
  const byKey = new Map(stored.map((finding) => [key(finding.sourceUrl, finding.targetUrl), finding]));
  const result: Reconciled = { create: [], seen: [], fixed: [] };

  for (const [source, targets] of run.linksByPage) {
    for (const target of targets) {
      const verdict = run.verdicts.get(target);
      if (verdict?.verdict !== "broken") continue;
      const kind = run.kindOf(target);
      const suggestion = kind === "internal" ? run.suggest(target) : null;
      const existing = byKey.get(key(source, target));
      if (existing) {
        result.seen.push({ id: existing.id, statusCode: verdict.status, problem: verdict.problem, suggestion, reopen: existing.state === "fixed" });
      } else {
        result.create.push({ sourceUrl: source, targetUrl: target, kind, statusCode: verdict.status, problem: verdict.problem, suggestion });
      }
    }
  }

  for (const finding of stored) {
    if (finding.state !== "open" && finding.state !== "sent") continue;
    const links = run.linksByPage.get(finding.sourceUrl);
    if (!links) continue; // page not read this run
    const gone = !links.has(finding.targetUrl);
    const works = run.verdicts.get(finding.targetUrl)?.verdict === "ok";
    if (gone || works) result.fixed.push(finding.id);
  }

  return result;
}
