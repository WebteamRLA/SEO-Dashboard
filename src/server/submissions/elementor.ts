import { UNNAMED_FORM } from "@/lib/domain/website-forms";
import type { SubmissionField } from "@/lib/types";
import { FIELDS, humanise, identityOf, pick, toSubmission as fluentToSubmission, type FlatFields, type ParsedSubmission } from "./fluent-forms";

/**
 * Maps an Elementor Pro Forms webhook body to a website form submission.
 *
 * Pure, so it is unit-tested. Elementor posts form-encoded data in one of two shapes:
 *
 * - "Advanced Data" on (what the setup asks for):
 *   `form[id]`, `form[name]`, `fields[<id>][id|type|title|value|raw_value|required]`
 *   and `meta[<key>][title|value]` for the form's metadata (date, time, page_url, …);
 * - "Advanced Data" off: every answer keyed by its field label, the metadata keyed
 *   by its title ("Page URL", "Remote IP", …), plus `form_id` and `form_name`.
 *
 * Elementor sends no entry id, so entries are told apart by their answers and,
 * when the form sends them, the date and time of the submission.
 */

const MAX_FIELD_LENGTH = 5000;
const MAX_FIELDS = 100;

/** Field types that are never an answer. */
const SKIPPED_TYPES = new Set(["honeypot", "recaptcha", "recaptcha_v3", "step", "html", "submit"]);

/** Metadata Elementor adds when "Advanced Data" is off, keyed by its title. Never an answer. */
const SIMPLE_META_TITLES = new Set(["date", "time", "page url", "user agent", "remote ip", "powered by"]);

/** Metadata that identifies the visitor. Dropped before the raw body is stored. */
const PRIVATE_META = ["remote_ip", "user_agent"];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const text = (value: unknown): string => {
  if (value === null || value === undefined) return "";
  if (Array.isArray(value)) return value.map(text).filter(Boolean).join(", ");
  if (isRecord(value)) return "";
  return String(value).replace(/\u0000/g, "").trim();
};

/** Lower-cased lookup key: "Phone Number" → "phone_number". */
const keyOf = (value: string) => value.trim().toLowerCase().replace(/\s+/g, "_");

/**
 * True for a body sent with "Advanced Data" on: answers under `fields`, the form under `form`.
 * Without Advanced Data, Elementor sends `form_id` and `form_name` instead, never these.
 */
export function isAdvancedData(body: Record<string, unknown>): boolean {
  return isRecord(body.fields) || isRecord(body.form);
}

/** The stored copy of the body, without the visitor's IP address and browser. */
export function redactPayload(body: Record<string, unknown>): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...body };
  if (isRecord(copy.meta)) {
    const meta = { ...copy.meta };
    for (const key of PRIVATE_META) delete meta[key];
    copy.meta = meta;
  }
  for (const key of Object.keys(copy)) {
    if (key.toLowerCase() === "remote ip" || key.toLowerCase() === "user agent") delete copy[key];
  }
  return copy;
}

interface ElementorField {
  id: string;
  type: string;
  label: string;
  value: string;
}

function readFields(raw: Record<string, unknown>): ElementorField[] {
  const fields: ElementorField[] = [];
  for (const [key, entry] of Object.entries(raw)) {
    if (!isRecord(entry)) continue;
    const id = text(entry.id) || key;
    const type = text(entry.type).toLowerCase();
    if (SKIPPED_TYPES.has(type)) continue;
    const value = (text(entry.value) || text(entry.raw_value)).slice(0, MAX_FIELD_LENGTH);
    if (!value) continue;
    fields.push({ id, type, label: text(entry.title) || humanise(id), value });
    if (fields.length >= MAX_FIELDS) break;
  }
  return fields;
}

function metaValue(meta: unknown, key: string): string | null {
  if (!isRecord(meta)) return null;
  const entry = meta[key];
  return (isRecord(entry) ? text(entry.value) : text(entry)) || null;
}

function fromAdvanced(body: Record<string, unknown>, context: { formName: string | null }): ParsedSubmission | null {
  const fields = isRecord(body.fields) ? readFields(body.fields) : [];
  if (fields.length === 0) return null;

  // Each answer under its field id and its label, so the usual names are found either way.
  const byKey: FlatFields = {};
  for (const field of fields) {
    byKey[keyOf(field.id)] ??= field.value;
    byKey[keyOf(field.label)] ??= field.value;
  }
  const ofType = (type: string) => fields.find((field) => field.type === type)?.value ?? null;

  const joinedName = [pick(byKey, FIELDS.firstName), pick(byKey, FIELDS.lastName)].filter(Boolean).join(" ") || null;
  const email = ofType("email") ?? pick(byKey, FIELDS.email);
  const form = isRecord(body.form) ? body.form : {};
  const formName = (text(form.name) || context.formName || UNNAMED_FORM).slice(0, 200);
  const answers: SubmissionField[] = fields.map((field) => ({ label: field.label, value: field.value }));
  const sentAt = [metaValue(body.meta, "date"), metaValue(body.meta, "time")].filter(Boolean).join(" ");

  return {
    entryId: null,
    identity: [identityOf(formName, answers), sentAt].filter(Boolean).join("\u001f"),
    formName,
    name: joinedName ?? pick(byKey, FIELDS.fullName),
    email: email?.toLowerCase() ?? null,
    phone: ofType("tel") ?? pick(byKey, FIELDS.phone),
    message: pick(byKey, FIELDS.message) ?? ofType("textarea"),
    pageUrl: metaValue(body.meta, "page_url"),
    spam: false,
    fields: answers,
  };
}

function fromSimple(
  body: Record<string, unknown>,
  context: { formName: string | null; siteUrl: string },
): ParsedSubmission | null {
  const answers: Record<string, unknown> = {};
  let pageUrl: string | null = null;
  const sentAt: string[] = [];
  for (const [key, value] of Object.entries(body)) {
    const lower = key.trim().toLowerCase();
    if (lower === "form_id") continue;
    if (SIMPLE_META_TITLES.has(lower)) {
      if (lower === "page url") pageUrl = text(value) || null;
      if (lower === "date" || lower === "time") sentAt.push(text(value));
      continue;
    }
    answers[key] = value;
  }
  const parsed = fluentToSubmission(answers, context);
  if (!parsed) return null;
  return {
    ...parsed,
    // Fluent Forms' parser would read an `id` answer as an entry id; Elementor sends none.
    entryId: null,
    identity: [parsed.identity, sentAt.filter(Boolean).join(" ")].filter(Boolean).join("\u001f"),
    pageUrl: pageUrl ?? parsed.pageUrl,
  };
}

/** Builds the submission from an Elementor webhook body. Null for a body with no answers. */
export function toElementorSubmission(
  body: Record<string, unknown>,
  context: { formName: string | null; siteUrl: string },
): ParsedSubmission | null {
  return isAdvancedData(body) ? fromAdvanced(body, context) : fromSimple(body, context);
}
