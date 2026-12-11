import { handleCustomHtmlWebhook } from "@/server/submissions/webhook";

/**
 * Custom HTML forms on the website, posted server to server with the X-Webhook-Secret
 * header. Entries are stored as submissions, like Fluent Forms' and Elementor's, and a
 * lead form's new entries become leads. See src/server/submissions/custom-html.ts for the body.
 */
export async function POST(request: Request) {
  return handleCustomHtmlWebhook(request);
}
