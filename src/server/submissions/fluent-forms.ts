import { UNNAMED_FORM } from "@/lib/domain/website-forms";

/**
 * Maps a Fluent Forms webhook body to a website form submission.
 *
 * Pure, so it is unit-tested. Fluent Forms sends either "All Fields" (every
 * field, keyed by its name attribute) or "Selected Fields", as JSON or as a
 * form-encoded body. Every RLA form names its fields differently, so contact
 * details are found by a list of likely names, and every answer is kept.
 */

import type { SubmissionField } from "@/lib/types";

/** A webhook body flattened to dotted, lower-cased keys: `names.first_name`. */
export type FlatFields = Record<string, string>;

export interface ParsedSubmission {
  /** Fluent Forms' entry id, when the webhook sends one. Unique only within one WordPress site. */
  entryId: string | null;
  /** The answers that make this entry what it is. Hashed into the dedupe key. */
  identity: string;
  formName: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  message: string | null;
  pageUrl: string | null;
  /** Fluent Forms marked the entry as spam. */
  spam: boolean;
  fields: SubmissionField[];
  /** When the visitor sent it, for a sender that says. Otherwise the time it arrives. */
  submittedAt?: Date;
}

/** The longest value kept for any one field. Protects the database and the UI. */
const MAX_FIELD_LENGTH = 5000;
/** More answers than any real form has. */
const MAX_FIELDS = 100;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const clean = (value: string) => value.replace(/\u0000/g, "").trim();

/** Flattens nested objects and arrays into dotted keys. Keys are lower-cased. */
export function flattenFields(value: unknown, prefix = "", out: FlatFields = {}): FlatFields {
  if (value === null || value === undefined) return out;
  if (Array.isArray(value)) {
    const scalars = value.filter((item) => item === null || typeof item !== "object");
    if (scalars.length === value.length) {
      const joined = scalars
        .map((item) => clean(String(item ?? "")))
        .filter(Boolean)
        .join(", ")
        .slice(0, MAX_FIELD_LENGTH);
      if (prefix && joined) out[prefix] = joined;
      return out;
    }
    value.forEach((item, index) => flattenFields(item, prefix ? `${prefix}.${index}` : String(index), out));
    return out;
  }
  if (typeof value === "object") {
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      const name = clean(key).toLowerCase();
      flattenFields(child, prefix ? `${prefix}.${name}` : name, out);
    }
    return out;
  }
  const text = clean(String(value));
  if (prefix && text) out[prefix] = text.slice(0, MAX_FIELD_LENGTH);
  return out;
}

const UNSAFE_KEYS = new Set(["__proto__", "prototype", "constructor"]);

/** Turns a form-encoded body into nested data: `names[first_name]=Ada` → `{ names: { first_name } }`. */
export function parseFormEncoded(body: string): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [rawKey, value] of new URLSearchParams(body)) {
    const path = rawKey.replace(/\]/g, "").split("[").filter((part, index) => index === 0 || part !== "");
    // Never walk into Object.prototype: `__proto__[x]=1` would pollute every object.
    if (path.some((part) => UNSAFE_KEYS.has(part))) continue;
    let node = result;
    path.forEach((part, index) => {
      if (index === path.length - 1) {
        const existing = node[part];
        node[part] = existing === undefined ? value : [existing, value].flat();
      } else {
        if (typeof node[part] !== "object" || node[part] === null) node[part] = {};
        node = node[part] as Record<string, unknown>;
      }
    });
  }
  return result;
}

/** Field names RLA forms are likely to use, best match first. Keys are flattened and lower-cased. */
export const FIELDS = {
  // Fluent Forms adds the stored entry under `__submission` (id, status, source_url, ...).
  entryId: ["__submission.id", "entry_id", "submission_id", "_submission_id", "submission.id"],
  formName: ["form_title", "form_name", "rla_form_name"],
  fullName: ["name", "full_name", "your_name", "fullname", "contact_name", "names"],
  firstName: ["names.first_name", "name.first_name", "first_name", "firstname", "fname"],
  lastName: ["names.last_name", "name.last_name", "last_name", "lastname", "lname"],
  email: ["email", "email_address", "your_email", "e-mail", "work_email"],
  phone: ["phone", "phone_number", "telephone", "tel", "mobile", "phone_no", "contact_number"],
  message: ["message", "your_message", "comments", "comment", "description", "project_details", "details", "enquiry", "inquiry"],
  pageUrl: ["__submission.source_url", "rla_page_url", "page_url", "source_url", "embed_url"],
  /** Fluent Forms' entry status: "unread", "read" or "spam". */
  status: ["__submission.status"],
  /** WordPress's own hidden field: the path of the page the form is on. */
  pagePath: ["_wp_http_referer"],
} as const;

/** Internal and anti-spam fields: never shown as an answer. */
const IGNORED_KEY = /^(_|ff_|g-recaptcha|h-captcha|cf-turnstile|wpnonce|nonce|token|rla_|gclid|fbclid|fluent_forms_honeypot)/;

/** Answers shown under a plainer label than their field name. */
const LABELS: Record<string, string> = {
  names: "Name",
  name: "Name",
  email: "Email",
  phone: "Phone",
  message: "Message",
};

/** The first of `keys` with a value. */
export function pick(fields: FlatFields, keys: readonly string[]): string | null {
  for (const key of keys) {
    if (fields[key]) return fields[key];
  }
  return null;
}

/** "your_message" → "Your message". */
export function humanise(key: string): string {
  const text = key.replace(/[._-]+/g, " ").replace(/\s+/g, " ").trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The label an answer is stored under when only its field name is known. `key` is lower-cased. */
export function answerLabel(key: string): string {
  return LABELS[key] ?? humanise(key);
}

/** One answer as text. Names arrive as objects (joined with spaces), checkboxes as lists. */
function answerText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return clean(value);
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.map(answerText).filter(Boolean).join(", ");
  if (isRecord(value)) {
    const looksLikeName = Object.keys(value).some((key) => /(first|middle|last)_name/i.test(key));
    return Object.values(value).map(answerText).filter(Boolean).join(looksLikeName ? " " : ", ");
  }
  return "";
}

/**
 * The parts of an entry that identify it: the same answers on the same form.
 * Leaves out page and tracking fields, which can differ when Fluent Forms
 * resends an entry from its admin screen.
 */
export function identityOf(formName: string, fields: readonly SubmissionField[]): string {
  return [formName, ...fields.map((field) => `${field.label}=${field.value}`)]
    .map((part) => part.trim().toLowerCase().replace(/\s+/g, " "))
    .join("\u001f");
}

/** The page URL: a full URL as sent, or WordPress's page path on the site. */
function pageUrlOf(fields: FlatFields, siteUrl: string): string | null {
  const url = pick(fields, FIELDS.pageUrl);
  if (url) return url;
  const path = pick(fields, FIELDS.pagePath);
  if (!path) return null;
  if (/^https?:\/\//i.test(path)) return path;
  return path.startsWith("/") ? `${siteUrl}${path}` : null;
}

/**
 * Builds the submission from a webhook body. Returns null for a body with no
 * answers at all, so empty or junk posts are not stored.
 */
export function toSubmission(
  body: Record<string, unknown>,
  context: { formName: string | null; siteUrl: string },
): ParsedSubmission | null {
  const flat = flattenFields(body);

  // Every top-level answer, in the order the form sent them. Names stay one answer.
  const fields: SubmissionField[] = [];
  for (const [rawKey, value] of Object.entries(body)) {
    const key = clean(rawKey).toLowerCase();
    if (!key || IGNORED_KEY.test(key) || FIELDS.entryId.includes(key as never) || FIELDS.formName.includes(key as never)) {
      continue;
    }
    const text = answerText(value).slice(0, MAX_FIELD_LENGTH);
    if (text) fields.push({ label: answerLabel(key), value: text });
    if (fields.length >= MAX_FIELDS) break;
  }
  if (fields.length === 0) return null;

  const joinedName = [pick(flat, FIELDS.firstName), pick(flat, FIELDS.lastName)].filter(Boolean).join(" ") || null;
  const name = joinedName ?? pick(flat, FIELDS.fullName);
  const email = pick(flat, FIELDS.email);
  const formName = (pick(flat, FIELDS.formName) ?? context.formName ?? UNNAMED_FORM).slice(0, 200);

  return {
    entryId: pick(flat, FIELDS.entryId),
    identity: identityOf(formName, fields),
    formName,
    name,
    email: email?.toLowerCase() ?? null,
    phone: pick(flat, FIELDS.phone),
    message: pick(flat, FIELDS.message),
    pageUrl: pageUrlOf(flat, context.siteUrl),
    spam: pick(flat, FIELDS.status)?.toLowerCase() === "spam",
    fields,
  };
}
