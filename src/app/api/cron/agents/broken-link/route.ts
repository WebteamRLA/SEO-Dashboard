import { runBrokenLinkAgent } from "@/server/agents/broken-links/run";
import { rejectCron } from "@/server/cron/auth";

/**
 * The Broken Link Agent's daily run (vercel.json crons). Vercel sends
 * `Authorization: Bearer $CRON_SECRET`; without that secret set, nothing runs.
 */
export const maxDuration = 300;

export async function GET(request: Request): Promise<Response> {
  const rejected = rejectCron(request);
  if (rejected) return rejected;
  return Response.json({ "broken-link": await runBrokenLinkAgent() });
}
