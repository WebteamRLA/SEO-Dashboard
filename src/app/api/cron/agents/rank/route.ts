import { runRankAgent } from "@/server/agents/rank/run";
import { rejectCron } from "@/server/cron/auth";

/**
 * The Keyword Rank Agent's weekly run, Monday 07:30 UTC (vercel.json crons).
 * Vercel sends `Authorization: Bearer $CRON_SECRET`; without it, nothing runs.
 */
export const maxDuration = 120;

export async function GET(request: Request): Promise<Response> {
  const rejected = rejectCron(request);
  if (rejected) return rejected;
  return Response.json({ "search-console": await runRankAgent() });
}
