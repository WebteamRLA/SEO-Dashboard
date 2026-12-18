import type { LinkCheck, LinkKind, LinkVerdict } from "./types";

/**
 * Whether a checked link is broken. Pure and tested. The rule throughout: say
 * "broken" only when the answer proves it. A site that blocks checkers, rate
 * limits or is slow today is "unchecked", so the team never chases a link
 * that works for visitors.
 */

/** Our own site: any 4xx/5xx is ours to fix, except "slow down" and "try later". */
const INTERNAL_UNCHECKABLE = new Set([0, 429, 503]);

/**
 * Other sites often refuse automated checks (401, 403, LinkedIn's 999) or
 * have a bad minute (5xx). Only these answers prove the page is gone.
 */
const EXTERNAL_GONE = new Set([404, 410]);

export function describeProblem(status: number): string {
  if (status === 404) return "Page not found (404)";
  if (status === 410) return "Page removed (410)";
  if (status >= 500) return `Server error (${status})`;
  return `Error ${status}`;
}

export function classifyLink(kind: LinkKind, check: LinkCheck): LinkVerdict {
  if (kind === "external" && check.failure === "dns") {
    return { verdict: "broken", status: 0, problem: "Website no longer exists" };
  }
  if (check.failure !== null || check.status === 0) return { verdict: "unchecked" };
  if (check.status < 400) return { verdict: "ok" };
  if (kind === "internal") {
    return INTERNAL_UNCHECKABLE.has(check.status)
      ? { verdict: "unchecked" }
      : { verdict: "broken", status: check.status, problem: describeProblem(check.status) };
  }
  return EXTERNAL_GONE.has(check.status)
    ? { verdict: "broken", status: check.status, problem: describeProblem(check.status) }
    : { verdict: "unchecked" };
}
