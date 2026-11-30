import { handleTeamworkWebhook } from "@/server/teamwork/webhook";

/** Teamwork calls this when a card on the Pipeline board changes. See src/server/teamwork/webhook.ts. */
export async function POST(request: Request) {
  return handleTeamworkWebhook(request);
}
