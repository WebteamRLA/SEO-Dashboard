import "server-only";
import { after } from "next/server";
import { NEW_LEAD_COLUMN_ID } from "@/lib/domain/lead-columns";
import { AUTO_LEAD_TAGGER, isLeadForm } from "@/lib/domain/website-forms";
import { createDb, releaseDb } from "@/server/db/client";
import { describeError } from "@/server/log";
import { readFormsSetting } from "./connection";
import { ensureLeadCard } from "./lead-card";
import { readLeadForms } from "./lead-forms";
import { redactPayload, toElementorSubmission } from "./elementor";
import { parseFormEncoded, toSubmission, type ParsedSubmission } from "./fluent-forms";
import { formOnPage, type FormOnPage } from "./form-labels";
import { relabelSubmission } from "./relabel";
import { Prisma } from "@/generated/prisma/client";

/**
 * Receives website form submissions from the RLA website:
 *
 * - Fluent Forms Pro (form > Settings & Integrations > WebHook), at /api/leads/fluent-forms;
 * - Elementor Pro Forms (Actions After Submit > Webhook), at /api/leads/elementor.
 *
 * Public, so it is guarded by a shared secret sent in the `X-Webhook-Secret`
 * header: the one an admin created on Settings › Integrations, otherwise
 * FLUENT_FORMS_WEBHOOK_SECRET. Both form plugins use the same secret. Each
 * entry is stored once: a resent webhook refreshes the same row.
 *
 * Optional `?form=Contact%20Us%20Form` on the webhook URL names the form, as
 * Fluent Forms does not send the form's title in the body.
 *
 * A new, non-spam entry from a lead form (Settings › Website forms) is stored
 * as a lead in First Contact, and its Teamwork card is made after the reply, so
 * a slow Teamwork never makes the website's webhook time out. Fluent Forms sends
 * field names, so before that the questions are read from the form's page.
 */

interface FormSource {
  /** Prefix of the stored entry key. Never change it: existing rows are found by it. */
  key: string;
  /** For the server log. */
  label: string;
  toSubmission: (body: Record<string, unknown>, context: { formName: string | null; siteUrl: string }) => ParsedSubmission | null;
  /** The body as stored. */
  payloadOf: (body: Record<string, unknown>) => Record<string, unknown>;
  /** Where to read the questions, for a plugin that sends only field names. */
  formOnPage: (body: Record<string, unknown>, pageUrl: string | null, siteUrl: string) => FormOnPage | null;
}

const FLUENT_FORMS: FormSource = { key: "fluentforms", label: "Fluent Forms", toSubmission, payloadOf: (body) => body, formOnPage };
const ELEMENTOR: FormSource = {
  key: "elementor",
  label: "Elementor",
  toSubmission: toElementorSubmission,
  payloadOf: redactPayload,
  formOnPage: () => null,
};

const NO_STORE = { "cache-control": "no-store" };
/** Form posts are small. Anything larger is not a genuine submission. */
const MAX_BODY_BYTES = 100_000;
const DEFAULT_SITE_URL = "https://rightleftagency.com";

function reply(status: number, body: Record<string, string>) {
  return Response.json(body, { status, headers: NO_STORE });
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

/** The secret forms must send, or why none is accepted. */
async function expectedSecret(source: FormSource): Promise<{ secret: string } | { refused: "disconnected" | "not-configured" | "error" }> {
  let saved;
  try {
    saved = await readFormsSetting();
  } catch (error) {
    console.error(`${source.label} webhook could not read its setting:`, describeError(error));
    return { refused: "error" };
  }
  if (saved?.mode === "off") return { refused: "disconnected" };
  if (saved?.mode === "secret") return { secret: saved.secret };
  const secret = process.env.FLUENT_FORMS_WEBHOOK_SECRET?.trim();
  return secret ? { secret } : { refused: "not-configured" };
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

async function handleFormWebhook(request: Request, source: FormSource): Promise<Response> {
  const setting = await expectedSecret(source);
  if ("refused" in setting) {
    if (setting.refused === "error") return reply(500, { status: "error" });
    if (setting.refused === "disconnected") return reply(503, { status: "disconnected" });
    console.error(`${source.label} webhook rejected: FLUENT_FORMS_WEBHOOK_SECRET is not set`);
    return reply(503, { status: "not-configured" });
  }
  const expected = setting.secret;
  const given = request.headers.get("x-webhook-secret")?.trim() ?? "";
  if (!given || !(await secretMatches(given, expected))) {
    return reply(401, { status: "unauthorized" });
  }

  const declaredLength = Number(request.headers.get("content-length") ?? 0);
  if (declaredLength > MAX_BODY_BYTES) return reply(413, { status: "too-large" });
  const raw = await readLimited(request, MAX_BODY_BYTES);
  if (raw === null) return reply(413, { status: "too-large" });

  let body: unknown;
  try {
    body = parseBody(raw, request.headers.get("content-type") ?? "");
  } catch {
    return reply(400, { status: "invalid-body" });
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return reply(400, { status: "invalid-body" });
  }

  let submission: ParsedSubmission | null;
  let payload: Prisma.InputJsonValue;
  let form: FormOnPage | null;
  try {
    const formParam = new URL(request.url).searchParams.get("form")?.trim().slice(0, 200) || null;
    const siteUrl = (process.env.WEBSITE_URL?.trim() || DEFAULT_SITE_URL).replace(/\/+$/, "");
    submission = source.toSubmission(body as Record<string, unknown>, { formName: formParam, siteUrl });
    payload = JSON.parse(JSON.stringify(source.payloadOf(body as Record<string, unknown>))) as Prisma.InputJsonValue;
    form = source.formOnPage(body as Record<string, unknown>, submission?.pageUrl ?? null, siteUrl);
  } catch {
    // Absurdly deep nesting overflows the flattener; no real form sends it.
    return reply(400, { status: "invalid-body" });
  }
  if (!submission) return reply(422, { status: "no-answers" });

  // The entry id is unique only within one WordPress site, so it is paired with
  // the entry's answers: a staging copy's entry 123 cannot overwrite the live
  // site's entry 123. Without an id, the same answers count as the same entry.
  const identityHash = toHex(await sha256(submission.identity));
  const entryKey = submission.entryId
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
    const existing = await db.formSubmission.findUnique({ where: { entryKey }, select: { id: true } });
    const autoLead = !existing && !submission.spam && isLeadForm(submission.formName, await leadFormsOrNone());
    const newId = crypto.randomUUID();
    const saved = await db.formSubmission.upsert({
      where: { entryKey },
      create: {
        id: newId,
        entryKey,
        ...data,
        ...(autoLead ? { isLead: true, leadTaggedAt: new Date(), leadTaggedBy: AUTO_LEAD_TAGGER, leadColumn: NEW_LEAD_COLUMN_ID } : {}),
      },
      update: data,
      select: { id: true, isLead: true, teamworkTaskId: true },
    });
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
    return reply(200, { status: "ok", id: saved.id });
  } catch (error) {
    // Two copies of one webhook at once: the other request stored it.
    if (isUniqueViolation(error)) return reply(200, { status: "ok" });
    // No request body in the log: it holds personal details.
    console.error(`${source.label} webhook failed to store a submission:`, describeError(error));
    return reply(500, { status: "error" });
  } finally {
    await releaseDb(db);
  }
}
