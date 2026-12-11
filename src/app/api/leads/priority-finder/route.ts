import { handlePriorityFinderPreflight, handlePriorityFinderWebhook } from "@/server/submissions/webhook";

/**
 * The SaaS Growth Priority Finder quiz, posted from the visitor's browser (fetch or
 * sendBeacon). No secret: only the origins in PRIORITY_FINDER_ORIGINS may post, and
 * only to the quiz's own form. See src/server/submissions/priority-finder.ts for the body.
 */
export async function POST(request: Request) {
  return handlePriorityFinderWebhook(request);
}

/** The CORS preflight a browser sends before posting JSON. */
export async function OPTIONS(request: Request) {
  return handlePriorityFinderPreflight(request);
}
