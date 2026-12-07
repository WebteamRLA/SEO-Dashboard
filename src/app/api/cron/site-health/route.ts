import { rejectCron } from "@/server/cron/auth";
import { runSiteHealthJobs } from "@/server/site-health/jobs";
import type { SiteHealthKind } from "@/server/site-health/types";

/**
 * Scheduled Site health checks (vercel.json crons). "daily" runs the speed test
 * and the indexing check; "weekly" runs the full site check. Vercel sends
 * `Authorization: Bearer $CRON_SECRET`; without that secret set, nothing runs.
 */
export const maxDuration = 300;

const TASKS: Record<string, SiteHealthKind[]> = { daily: ["speed", "indexing"], weekly: ["crawl"] };

export async function GET(request: Request): Promise<Response> {
  const rejected = rejectCron(request);
  if (rejected) return rejected;

  const kinds = TASKS[new URL(request.url).searchParams.get("task") ?? ""];
  if (!kinds) return Response.json({ error: "Unknown task. Use ?task=daily or ?task=weekly." }, { status: 400 });

  return Response.json(await runSiteHealthJobs(kinds));
}
