import { runAiVisibilityCheck } from "@/server/ai-visibility/jobs";
import { rejectCron } from "@/server/cron/auth";

/**
 * The weekly AI visibility check (vercel.json crons): every buyer question,
 * asked of each AI tool through DataForSEO. Vercel sends
 * `Authorization: Bearer $CRON_SECRET`; without that secret set, nothing runs.
 */
export const maxDuration = 300;

export async function GET(request: Request): Promise<Response> {
  const rejected = rejectCron(request);
  if (rejected) return rejected;
  return Response.json({ check: await runAiVisibilityCheck() });
}
