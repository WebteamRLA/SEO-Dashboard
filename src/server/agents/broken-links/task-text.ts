import type { LinkKind } from "./types";

/** The Teamwork task for one broken link. Pure and tested. */

export interface FindingForTask {
  sourceUrl: string;
  targetUrl: string;
  kind: LinkKind;
  problem: string;
  suggestion: string | null;
  firstSeenAt: Date;
}

function path(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}` || "/";
  } catch {
    return url;
  }
}

export function brokenLinkTask(finding: FindingForTask, dashboardUrl: string | null): { name: string; description: string } {
  const fix =
    finding.kind === "internal"
      ? finding.suggestion
        ? `Redirect the broken address to ${finding.suggestion}, or change the link to point there.`
        : "Change the link to a page that works, add a redirect, or remove the link."
      : "Replace the link with a working page on that site, or remove it.";
  const lines = [
    "The Broken Link Agent found a broken link on the website.",
    "",
    `Page: ${finding.sourceUrl}`,
    `Broken link: ${finding.targetUrl} (${finding.kind === "internal" ? "our site" : "another site"})`,
    `Problem: ${finding.problem}`,
    `Suggested fix: ${fix}`,
    `First seen: ${finding.firstSeenAt.toISOString().slice(0, 10)}`,
    "",
    dashboardUrl ? `Sent from the SEO Dashboard: ${dashboardUrl}` : "Sent from the SEO Dashboard (AI Agents › Broken Link Agent).",
  ];
  return { name: `Fix broken link on ${path(finding.sourceUrl)}`, description: lines.join("\n") };
}
