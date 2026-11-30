import "server-only";
import { describeError } from "@/server/log";
import { pullLeadCard } from "./lead-cards";

/**
 * Teamwork webhook (Teamwork > Settings > Webhooks, set up by a Teamwork
 * admin) for task events on the Pipeline board: TASK.MOVED, TASK.UPDATED and
 * the like. Each call names a card; the dashboard reads that card from
 * Teamwork and moves its lead to match, so a move in Teamwork shows at once.
 *
 * Guarded by the webhook's token: Teamwork sends an HMAC-SHA256 of the body,
 * keyed with the token, in the X-Projects-Signature header. The token is
 * TEAMWORK_WEBHOOK_TOKEN here.
 */

const NO_STORE = { "cache-control": "no-store" };
const MAX_BODY_BYTES = 200_000;

function reply(status: number, body: Record<string, string | boolean>) {
  return Response.json(body, { status, headers: NO_STORE });
}

async function hmacHex(key: string, body: string): Promise<string> {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", cryptoKey, new TextEncoder().encode(body)));
  return Array.from(signature, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Constant-time comparison, so the response time does not leak the signature. */
function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let index = 0; index < a.length; index++) difference |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return difference === 0;
}

/** The card id, wherever this version of Teamwork's payload puts it. */
export function taskIdFrom(body: unknown): number | null {
  if (typeof body !== "object" || body === null) return null;
  const record = body as Record<string, unknown>;
  const task = typeof record.task === "object" && record.task !== null ? (record.task as Record<string, unknown>) : null;
  for (const candidate of [task?.id, record.objectId, record.taskId]) {
    const id = Number(candidate);
    if (Number.isInteger(id) && id > 0) return id;
  }
  return null;
}

function parseBody(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    // Older Teamwork webhooks post form fields: event=TASK.MOVED&objectId=123
    return Object.fromEntries(new URLSearchParams(raw));
  }
}

export async function handleTeamworkWebhook(request: Request): Promise<Response> {
  const token = process.env.TEAMWORK_WEBHOOK_TOKEN?.trim();
  if (!token) {
    console.error("Teamwork webhook rejected: TEAMWORK_WEBHOOK_TOKEN is not set");
    return reply(503, { status: "not-configured" });
  }
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return reply(413, { status: "too-large" });
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return reply(413, { status: "too-large" });

  const given = request.headers.get("x-projects-signature")?.trim().toLowerCase() ?? "";
  if (!given || !sameText(given, await hmacHex(token, raw))) return reply(401, { status: "unauthorized" });

  const taskId = taskIdFrom(parseBody(raw));
  // Events about other things (comments, projects): accepted, nothing to do.
  if (!taskId) return reply(200, { status: "ignored" });
  try {
    const moved = await pullLeadCard(taskId);
    return reply(200, { status: "ok", moved });
  } catch (error) {
    console.error("Teamwork webhook could not update a lead:", describeError(error));
    // 500 lets Teamwork retry later.
    return reply(500, { status: "error" });
  }
}
