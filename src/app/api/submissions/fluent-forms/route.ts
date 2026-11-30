import { handleFluentFormsWebhook } from "@/server/submissions/webhook";

/** Fluent Forms webhook: every website form submission lands here. See src/server/submissions/webhook.ts. */
export async function POST(request: Request) {
  return handleFluentFormsWebhook(request);
}
