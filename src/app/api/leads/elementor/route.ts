import { handleElementorWebhook } from "@/server/submissions/webhook";

/**
 * Elementor Pro Forms webhook (Actions After Submit › Webhook, "Advanced Data" on).
 * Entries are stored as submissions, like Fluent Forms'. See src/server/submissions/webhook.ts.
 */
export async function POST(request: Request) {
  return handleElementorWebhook(request);
}
