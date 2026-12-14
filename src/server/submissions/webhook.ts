import "server-only";
import { after } from "next/server";
import { NEW_LEAD_COLUMN_ID } from "@/lib/domain/lead-columns";
import { AUTO_LEAD_TAGGER, isLeadForm } from "@/lib/domain/website-forms";
import { createDb, releaseDb } from "@/server/db/client";
import { describeError } from "@/server/log";
import { readFormsSetting } from "./connection";
import { ensureLeadCard } from "./lead-card";
import { readLeadForms } from "./lead-forms";
import { parseCustomHtmlSubmission } from "./custom-html";
import { allowedOrigins, corsHeaders, honeypotFilled, parsePriorityFinderSubmission, priorityFinderPayload } from "./priority-finder";
import { redactPayload, toElementorSubmission } from "./elementor";
import { parseFormEncoded, toSubmission, type ParsedSubmission } from "./fluent-forms";
import { formOnPage, type FormOnPage } from "./form-labels";
import { relabelSubmission } from "./relabel";
import { VISIT_SOURCE_KEY } from "@/lib/domain/visit-source";
import { Prisma } from "@/generated/prisma/client";

/**
 * Receives website form submissions from the RLA website:
 *
 * - Fluent Forms Pro (form > Settings & Integrations > WebHook), at /api/leads/fluent-forms;
 * - Elementor Pro Forms (Actions After Submit > Webhook), at /api/leads/elementor;
 * - the website's own custom HTML forms, posted by the site's server, at /api/leads/html;
 * - the SaaS Growth Priority Finder quiz, posted from the visitor's browser, at
 *   /api/leads/priority-finder (see priority-finder.ts).
 *
 * Public, so each is guarded. The first three need a shared secret sent in the
 * `X-Webhook-Secret` header: the one an admin created on Settings › Integrations,
 * otherwise FLUENT_FORMS_WEBHOOK_SECRET. Both form plugins and the custom forms
 * use the same secret. Each entry is stored once: a resent webhook refreshes the
 * same row.
 *
 * A browser cannot keep a secret, so the quiz is guarded by its origin instead:
 * only the origins listed in PRIORITY_FINDER_ORIGINS (comma-separated, exact,
 * e.g. `https://quiz.example.com,http://localhost:5173`) may post, and each
 * reply to them carries CORS headers. Unset, the quiz is refused (503). It can
 * post to its own form only, whose name is fixed on the server. Switching the
 * website forms off (Settings › Integrations) refuses it too.
 *
 * Optional `?form=Contact%20Us%20Form` on the webhook URL names the form, as
 * Fluent Forms does not send the form's title in the body.
 *
 * Custom HTML entries carry their own submission id, which alone identifies
 * them: a resend (a retry) is answered "duplicate" and leaves the stored entry
 * as first received.
 *
 * A new, non-spam entry from a lead form (Settings › Website forms) is stored
 * as a lead in First Contact, and its Teamwork card is made after the reply, so
 * a slow Teamwork never makes the website's webhook time out. Fluent Forms sends
 * field names, so before that the questions are read from the form's page.
 */

/** Who may post: the reply that refuses the request, or the headers every later reply carries. */
type Authorization = { ok: true; headers: Record<string, string> } | { ok: false; response: Response };

interface FormSource {
  /** Prefix of the stored entry key. Never change it: existing rows are found by it. */
  key: string;
  /** For the server log. */
  label: string;
  /** Checks the request may post, before its body is read. */
  authorize: (request: Request, source: FormSource) => Promise<Authorization>;
  /** A bot's entry: answered "ok", and nothing is stored. */
  isBot?: (body: Record<string, unknown>) => boolean;
  /** The entry; null for a body with no answers; or, for a body of a fixed shape, what is wrong with it. */
  toSubmission: (
    body: Record<string, unknown>,
    context: { formName: string | null; siteUrl: string },
  ) => ParsedSubmission | null | { errors: string[] };
  /** The body as stored. */
  payloadOf: (body: Record<string, unknown>) => Record<string, unknown>;
  /** Where to read the questions, for a plugin that sends only field names. */
  formOnPage: (body: Record<string, unknown>, pageUrl: string | null, siteUrl: string) => FormOnPage | null;
  /** New entries from a lead form become leads in First Contact, with a Teamwork card. */
  leadForms: boolean;
  /**
   * The stored key, by the sender's own unique id. Without it, the plugin's
   * entry id is paired with the answers (see below).
   */
  entryKeyOf?: (submission: ParsedSubmission) => string;
  /**
   * A resent entry refreshes the stored row. Otherwise the row stays as first
   * received, and the resend is answered "duplicate".
   */
  refreshOnResend: boolean;
}

const FLUENT_FORMS: FormSource = {
  key: "fluentforms",
  label: "Fluent Forms",
  authorize: authorizeBySecret,
  toSubmission,
  payloadOf: (body) => body,
  formOnPage,
  leadForms: true,
  refreshOnResend: true,
};
const ELEMENTOR: FormSource = {
  key: "elementor",
  label: "Elementor",
  authorize: authorizeBySecret,
  toSubmission: toElementorSubmission,
  payloadOf: redactPayload,
  formOnPage: () => null,
  leadForms: true,
  refreshOnResend: true,
};
const CUSTOM_HTML: FormSource = {
  key: "html",
  label: "Custom HTML",
  authorize: authorizeBySecret,
  toSubmission: (body) => {
    const parsed = parseCustomHtmlSubmission(body);
    return parsed.ok ? parsed.submission : { errors: parsed.errors };
  },
  payloadOf: (body) => body,
  formOnPage: () => null,
  leadForms: true,
  // The id is validated to be short and plain, so it goes in the key as sent.
  entryKeyOf: (submission) => `html:${submission.entryId}`,
  refreshOnResend: false,
};
const PRIORITY_FINDER: FormSource = {
  key: "priority-finder",
  label: "Priority Finder",
  authorize: authorizeByOrigin,
  isBot: honeypotFilled,
  toSubmission: (body) => {
    const parsed = parsePriorityFinderSubmission(body);
    return parsed.ok ? parsed.submission : { errors: parsed.errors };
  },
  payloadOf: priorityFinderPayload,
  formOnPage: () => null,
  leadForms: true,
  // The id is checked to be a UUID, so it goes in the key as sent.
  entryKeyOf: (submission) => `priority-finder:${submission.entryId}`,
  refreshOnResend: false,
};

const NO_STORE = { "cache-control": "no-store" };
/** Form posts are small. Anything larger is not a genuine submission. */
const MAX_BODY_BYTES = 100_000;
const DEFAULT_SITE_URL = "https://rightleftagency.com";

/** How long a sender should wait before retrying after a failure on our side, in seconds. */
const RETRY_AFTER_SECONDS = "60";

function reply(status: number, body: Record<string, unknown>, extraHeaders: Record<string, string> = {}) {
  const headers: Record<string, string> = { ...NO_STORE, ...extraHeaders };
  // Only for a failure that may pass. A 503 means the forms are switched off: retrying will not help.
  if (status === 500) headers["retry-after"] = RETRY_AFTER_SECONDS;
  return Response.json(body, { status, headers });
}

async function sha256(text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

/** Compares digests in constant time, so the response time does not leak the secret. */
async function secretMatches(given: string, expected: string): Promise<boolean> {
  const [a, b] = await Promise.all([sha256(given), sha256(expected)]);
  let difference = 0;
  for (let index = 0; index < a.length; index++) difference |= (a[index] ?? 0) ^ (b[index] ?? 0);
  return difference === 0;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Reads the body, stopping once it passes `limit` bytes. Null when it is too large. */
async function readLimited(request: Request, limit: number): Promise<string | null> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

/**
 * The new body, with the visit source of the stored one when it had one. A
 * resent entry comes from wp-admin or a retry queue, never with the visitor's
 * own cookie, so the first delivery's source is the one to keep.
 */
export function keepVisitSource(next: Prisma.InputJsonValue, stored: unknown): Prisma.InputJsonValue {
  const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
  if (!isObject(stored) || stored[VISIT_SOURCE_KEY] === undefined || !isObject(next)) return next;
  return { ...next, [VISIT_SOURCE_KEY]: stored[VISIT_SOURCE_KEY] } as Prisma.InputJsonValue;
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "P2002";
}

function parseBody(raw: string, contentType: string): unknown {
  if (contentType.includes("application/json")) return JSON.parse(raw);
  if (contentType.includes("application/x-www-form-urlencoded")) return parseFormEncoded(raw);
  // Unlabelled: try JSON, then form encoding.
  try {
    return JSON.parse(raw);
  } catch {
    return parseFormEncoded(raw);
  }
}

/** The website forms' setting, or the reply refusing every form while it cannot be read or they are switched off. */
async function formsSetting(
  source: FormSource,
  headers: Record<string, string>,
): Promise<{ saved: Awaited<ReturnType<typeof readFormsSetting>> } | { refused: Response }> {
  let saved;
  try {
    saved = await readFormsSetting();
  } catch (error) {
    console.error(`${source.label} webhook could not read its setting:`, describeError(error));
    return { refused: reply(500, { status: "error" }, headers) };
  }
  if (saved?.mode === "off") return { refused: reply(503, { status: "disconnected" }, headers) };
  return { saved };
}

/** The shared secret in X-Webhook-Secret: the dashboard's, otherwise FLUENT_FORMS_WEBHOOK_SECRET. */
async function authorizeBySecret(request: Request, source: FormSource): Promise<Authorization> {
  const setting = await formsSetting(source, {});
  if ("refused" in setting) return { ok: false, response: setting.refused };
  const expected = setting.saved?.mode === "secret" ? setting.saved.secret : process.env.FLUENT_FORMS_WEBHOOK_SECRET?.trim() || null;
  if (expected === null) {
    console.error(`${source.label} webhook rejected: FLUENT_FORMS_WEBHOOK_SECRET is not set`);
    return { ok: false, response: reply(503, { status: "not-configured" }) };
  }
  const given = request.headers.get("x-webhook-secret")?.trim() ?? "";
  if (!given || !(await secretMatches(given, expected))) {
    return { ok: false, response: reply(401, { status: "unauthorized" }) };
  }
  return { ok: true, headers: {} };
}

/** An Origin listed in PRIORITY_FINDER_ORIGINS, with the CORS headers for it. Reads no database. */
function checkOrigin(request: Request, source: FormSource): Authorization {
  const origins = allowedOrigins(process.env.PRIORITY_FINDER_ORIGINS);
  if (origins.length === 0) {
    console.error(`${source.label} webhook rejected: PRIORITY_FINDER_ORIGINS is not set`);
    return { ok: false, response: reply(503, { status: "not-configured" }) };
  }
  const origin = request.headers.get("origin");
  if (!origin || !origins.includes(origin)) return { ok: false, response: reply(403, { status: "forbidden" }) };
  return { ok: true, headers: corsHeaders(origin) };
}

/** A browser on an allowed origin, while the website forms are switched on. */
async function authorizeByOrigin(request: Request, source: FormSource): Promise<Authorization> {
  const allowed = checkOrigin(request, source);
  if (!allowed.ok) return allowed;
  const setting = await formsSetting(source, allowed.headers);
  return "refused" in setting ? { ok: false, response: setting.refused } : allowed;
}

/** The lead forms, or none when they cannot be read: the entry is still stored, just not as a lead. */
async function leadFormsOrNone(): Promise<string[]> {
  try {
    return await readLeadForms();
  } catch (error) {
    console.error("Website form webhook could not read the lead forms:", describeError(error));
    return [];
  }
}

export function handleFluentFormsWebhook(request: Request): Promise<Response> {
  return handleFormWebhook(request, FLUENT_FORMS);
}

export function handleElementorWebhook(request: Request): Promise<Response> {
  return handleFormWebhook(request, ELEMENTOR);
}

export function handleCustomHtmlWebhook(request: Request): Promise<Response> {
  return handleFormWebhook(request, CUSTOM_HTML);
}

export function handlePriorityFinderWebhook(request: Request): Promise<Response> {
  return handleFormWebhook(request, PRIORITY_FINDER);
}

/** The browser's preflight before the quiz posts JSON: allowed origins only. */
export function handlePriorityFinderPreflight(request: Request): Response {
  const allowed = checkOrigin(request, PRIORITY_FINDER);
  if (!allowed.ok) return allowed.response;
  return new Response(null, { status: 204, headers: { ...NO_STORE, ...allowed.headers } });
}

async function handleFormWebhook(request: Request, source: FormSource): Promise<Response> {
  const authorization = await source.authorize(request, source);
  if (!authorization.ok) return authorization.response;
  const send = (status: number, body: Record<string, unknown>) => reply(status, body, authorization.headers);

  const declaredLength = Number(request.headers.get("content-length") ?? 0);
  if (declaredLength > MAX_BODY_BYTES) return send(413, { status: "too-large" });
  const raw = await readLimited(request, MAX_BODY_BYTES);
  if (raw === null) return send(413, { status: "too-large" });

  let body: unknown;
  try {
    body = parseBody(raw, request.headers.get("content-type") ?? "");
  } catch {
    return send(400, { status: "invalid-body" });
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return send(400, { status: "invalid-body" });
  }
  if (source.isBot?.(body as Record<string, unknown>)) return send(200, { status: "ok" });

  let submission: ParsedSubmission | null | { errors: string[] };
  let payload: Prisma.InputJsonValue;
  let form: FormOnPage | null;
  try {
    const formParam = new URL(request.url).searchParams.get("form")?.trim().slice(0, 200) || null;
    const siteUrl = (process.env.WEBSITE_URL?.trim() || DEFAULT_SITE_URL).replace(/\/+$/, "");
    submission = source.toSubmission(body as Record<string, unknown>, { formName: formParam, siteUrl });
    payload = JSON.parse(JSON.stringify(source.payloadOf(body as Record<string, unknown>))) as Prisma.InputJsonValue;
    form = submission && !("errors" in submission) ? source.formOnPage(body as Record<string, unknown>, submission.pageUrl, siteUrl) : null;
  } catch {
    // Absurdly deep nesting overflows the flattener; no real form sends it.
    return send(400, { status: "invalid-body" });
  }
  if (!submission) return send(422, { status: "no-answers" });
  if ("errors" in submission) return send(422, { status: "invalid", errors: submission.errors });

  // The entry id is unique only within one WordPress site, so it is paired with
  // the entry's answers: a staging copy's entry 123 cannot overwrite the live
  // site's entry 123. Without an id, the same answers count as the same entry.
  const identityHash = toHex(await sha256(submission.identity));
  const entryKey = source.entryKeyOf
    ? source.entryKeyOf(submission)
    : submission.entryId
      ? `${source.key}:${submission.entryId}:${identityHash.slice(0, 16)}`
      : `${source.key}:content:${identityHash}`;

  const data = {
    entryId: submission.entryId,
    formName: submission.formName,
    name: submission.name,
    email: submission.email,
    phone: submission.phone,
    message: submission.message,
    pageUrl: submission.pageUrl,
    spam: submission.spam,
    fields: submission.fields as unknown as Prisma.InputJsonValue,
    payload,
  };

  const db = createDb();
  try {
    // Only a first delivery can become a lead by itself: a resent entry keeps
    // whatever the team decided about it.
    const existing = await db.formSubmission.findUnique({ where: { entryKey }, select: { id: true, payload: true } });
    if (existing && !source.refreshOnResend) return send(200, { status: "duplicate", id: existing.id });
    // How the visitor reached the site is known only when they submit: a resend keeps the first one.
    if (existing) data.payload = keepVisitSource(data.payload, existing.payload);
    const autoLead = source.leadForms && !existing && !submission.spam && isLeadForm(submission.formName, await leadFormsOrNone());
    const newId = crypto.randomUUID();
    const saved = await db.formSubmission.upsert({
      where: { entryKey },
      create: {
        id: newId,
        entryKey,
        ...data,
        ...(submission.submittedAt ? { submittedAt: submission.submittedAt } : {}),
        ...(autoLead ? { isLead: true, leadTaggedAt: new Date(), leadTaggedBy: AUTO_LEAD_TAGGER, leadColumn: NEW_LEAD_COLUMN_ID } : {}),
      },
      // A copy arriving at the same moment as the first lands here.
      update: source.refreshOnResend ? data : {},
      select: { id: true, isLead: true, teamworkTaskId: true },
    });
    if (!source.refreshOnResend && saved.id !== newId) return send(200, { status: "duplicate", id: saved.id });
    // Only the request that created the row makes the card: a copy of the same
    // webhook arriving at the same moment lands on the update branch instead.
    const makeCard = autoLead && saved.id === newId && saved.isLead && saved.teamworkTaskId === null;
    if (makeCard || form) {
      const { fields } = submission;
      after(async () => {
        // First, so the card has the questions, the company and the source too.
        if (form) await relabelSubmission(saved.id, form, fields, body as Record<string, unknown>);
        if (!makeCard) return;
        const warning = await ensureLeadCard(saved.id);
        if (warning) console.error(`${source.label} webhook: a lead form's entry is in Leads, but its Teamwork card was not made or not placed.`);
      });
    }
    return send(200, { status: "ok", id: saved.id });
  } catch (error) {
    // Two copies of one webhook at once: the other request stored it.
    if (isUniqueViolation(error)) return send(200, { status: source.refreshOnResend ? "ok" : "duplicate" });
    // No request body in the log: it holds personal details.
    console.error(`${source.label} webhook failed to store a submission:`, describeError(error));
    return send(500, { status: "error" });
  } finally {
    await releaseDb(db);
  }
}
