import { ISSUES, type PageIssueType } from "./catalog";

/** The Teamwork task for one kind of issue, on one page or many. Pure and tested. */

export interface PageFindingForTask {
  url: string;
  detail: string | null;
  context: string | null;
}

const AGENT_NAME = { "meta-tags": "SEO Title & Meta Agent", "keyword-density": "Keyword Density Agent" } as const;

function path(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}` || "/";
  } catch {
    return url;
  }
}

export function pageFindingTask(
  type: PageIssueType,
  findings: readonly PageFindingForTask[],
  dashboardUrl: string | null,
): { name: string; description: string } {
  const info = ISSUES[type];
  const agent = AGENT_NAME[info.agent];
  const from = dashboardUrl ? `Sent from the SEO Dashboard: ${dashboardUrl}` : `Sent from the SEO Dashboard (AI Agents › ${agent}).`;
  const [first] = findings;

  if (findings.length === 1 && first) {
    const lines = [
      `The ${agent} found an issue on the website.`,
      "",
      `Page: ${first.url}`,
      `Issue: ${info.title}${first.detail ? ` – ${first.detail}` : ""}`,
      ...(first.context && info.contextLabel ? [`${info.contextLabel} now: ${first.context}`] : []),
      `What to do: ${info.fix}`,
      "",
      from,
    ];
    return { name: `${info.title}: ${path(first.url)}`, description: lines.join("\n") };
  }

  const lines = [
    `The ${agent} found the same issue on ${findings.length} pages.`,
    "",
    `Issue: ${info.title}`,
    `What to do: ${info.fix}`,
    "",
    "Pages:",
    ...findings.map((finding) => `- ${finding.url}${finding.detail ? ` (${finding.detail})` : ""}`),
    "",
    from,
  ];
  return { name: `${info.title}: ${findings.length} pages`, description: lines.join("\n") };
}
