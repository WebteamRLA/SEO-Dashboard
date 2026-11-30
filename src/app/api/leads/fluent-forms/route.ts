import { handleFluentFormsWebhook } from "@/server/submissions/webhook";

/**
 * The address the website's existing Fluent Forms webhook feeds already use.
 * Same handler as /api/submissions/fluent-forms: entries are stored as submissions.
 */
export async function POST(request: Request) {
  return handleFluentFormsWebhook(request);
}
