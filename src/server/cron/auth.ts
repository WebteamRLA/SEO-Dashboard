import "server-only";

/** Compares in time that does not depend on where the strings differ, so the secret cannot be guessed by timing. */
function sameText(a: string, b: string): boolean {
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  let difference = left.length ^ right.length;
  for (let i = 0; i < right.length; i++) difference |= (left[i] ?? 0) ^ right[i]!;
  return difference === 0;
}

/**
 * Vercel cron requests carry `Authorization: Bearer $CRON_SECRET`. Returns the
 * response to send when the request is not allowed, or null when it is.
 */
export function rejectCron(request: Request): Response | null {
  const secret = process.env.CRON_SECRET;
  if (!secret) return Response.json({ error: "CRON_SECRET is not set." }, { status: 503 });
  if (!sameText(request.headers.get("authorization") ?? "", `Bearer ${secret}`)) return new Response("Unauthorized", { status: 401 });
  return null;
}
