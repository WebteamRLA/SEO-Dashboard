import { z } from "zod";
import type { SubmissionField } from "@/lib/types";
import { answerLabel, FIELDS, identityOf, pick, type FlatFields, type ParsedSubmission } from "./fluent-forms";

/**
 * Maps a custom HTML form's webhook body to a website form submission.
 *
 * Pure, so it is unit-tested. Custom forms are ours, so unlike the plugins'
 * bodies this one has a fixed shape, and a body that breaks it is refused with
 * every problem listed, so whoever wires up a form can fix it:
 *
 *   {
 *     "submission_id": "6f1c…",            // required: unique across every custom form
 *     "form_name": "Free Audit Form",       // required
 *     "source": "https://rightleftagency.com/audit/",  // optional: the page (or site) the form is on
 *     "submitted_at": "2026-12-11T09:30:00Z",          // optional: when the visitor sent it
 *     "fields": { "Name": "Ada", "email": "ada@example.com", "services": ["SEO", "PPC"] }
 *   }
 *
 * The submission id is what makes a resend (a retry) the same entry, so it
 * must stay the same across retries and differ between entries: a UUID made
 * when the visitor submits is right.
 */

const MAX_FIELD_LENGTH = 5000;
const MAX_FIELDS = 100;
/** How far ahead of the dashboard's clock a sender's clock may be. Beyond it, the time is not trusted. */
const CLOCK_SKEW_MS = 5 * 60_000;
/** The oldest sender's time kept. An older one is a wrong clock or a stale queue: the arrival time is used instead. */
const MAX_AGE_MS = 7 * 24 * 60 * 60_000;
/** Names that would read Object.prototype instead of a field. */
const RESERVED_NAMES = new Set(["__proto__", "constructor", "prototype"]);

const scalar = z.union([z.string(), z.number(), z.boolean(), z.null()]);
const answer = z.union([scalar, z.array(scalar).max(MAX_FIELDS), z.record(z.string(), scalar)]);

const customHtmlBody = z.object({
  submission_id: z
    .string({ error: "is required" })
    .trim()
    .min(1, "is required")
    .max(128, "is longer than 128 characters")
    .regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/, "may only use letters, digits, '.', '_', ':' and '-'"),
  form_name: z.string({ error: "is required" }).trim().min(1, "is required").max(200, "is longer than 200 characters"),
  source: z.string().trim().max(2000, "is longer than 2000 characters").optional(),
  submitted_at: z.iso.datetime({ offset: true, error: "is not an ISO 8601 date and time" }).optional(),
  fields: z
    .record(
      z
        .string()
        .trim()
        .min(1, "has an empty field name")
        .max(200, "has a field name longer than 200 characters")
        .refine((name) => !RESERVED_NAMES.has(name.toLowerCase()), "uses a reserved field name"),
      answer,
      // Only for a value that is not an object, so a bad field name keeps its own message.
      { error: (issue) => (issue.code === "invalid_type" ? "must be an object of field names and answers" : undefined) },
    )
    .refine((fields) => Object.keys(fields).length <= MAX_FIELDS, `has more than ${MAX_FIELDS} fields`),
});

export type CustomHtmlParse = { ok: true; submission: ParsedSubmission } | { ok: false; errors: string[] };

const clean = (value: string) => value.replace(/\u0000/g, "").trim();

function answerText(value: z.infer<typeof answer>): string {
  if (value === null) return "";
  if (Array.isArray(value)) return value.map(answerText).filter(Boolean).join(", ");
  if (typeof value === "object") {
    const looksLikeName = Object.keys(value).some((key) => /(first|middle|last)_?name/i.test(key));
    return Object.values(value).map(answerText).filter(Boolean).join(looksLikeName ? " " : ", ");
  }
  return clean(String(value));
}

/** A field name written as a name ("your_email") gets a readable label; one written as a label keeps it. */
function labelOf(key: string): string {
  return /^[a-z0-9_.-]+$/.test(key) ? answerLabel(key) : key;
}

/** Lookup key for contact details: "Phone Number" → "phone_number". */
const keyOf = (value: string) => value.trim().toLowerCase().replace(/[\s-]+/g, "_");

function pageUrlOf(source: string | undefined): string | null {
  if (!source) return null;
  try {
    const url = new URL(source);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

/** When the visitor sent it: the sender's time, unless it is ahead of ours or more than a week old. */
function submittedAtOf(value: string | undefined, now: Date): Date | undefined {
  if (!value) return undefined;
  const at = new Date(value);
  const age = now.getTime() - at.getTime();
  return age < -CLOCK_SKEW_MS || age > MAX_AGE_MS ? undefined : at;
}

/** Builds the submission from a custom form's body, or lists what is wrong with the body. */
export function parseCustomHtmlSubmission(body: unknown, now = new Date()): CustomHtmlParse {
  const parsed = customHtmlBody.safeParse(body);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.slice(0, 20).map((issue) => {
        const path = issue.path.map(String).join(".");
        return path ? `${path} ${issue.message}` : issue.message;
      }),
    };
  }
  const { submission_id: submissionId, form_name: rawFormName, source, submitted_at: submittedAt, fields: rawFields } = parsed.data;

  const fields: SubmissionField[] = [];
  const byKey: FlatFields = Object.create(null) as FlatFields;
  for (const [rawKey, value] of Object.entries(rawFields)) {
    const key = clean(rawKey);
    const text = answerText(value).slice(0, MAX_FIELD_LENGTH);
    if (!key || !text) continue;
    const label = labelOf(key);
    fields.push({ label, value: text });
    byKey[keyOf(key)] ??= text;
    byKey[keyOf(label)] ??= text;
    // A name sent as { first_name, last_name } is found like a plugin's.
    if (value && typeof value === "object" && !Array.isArray(value)) {
      for (const [part, partValue] of Object.entries(value)) {
        const partText = answerText(partValue);
        if (!partText) continue;
        byKey[`${keyOf(key)}.${keyOf(part)}`] ??= partText;
        byKey[keyOf(part)] ??= partText;
      }
    }
  }
  if (fields.length === 0) return { ok: false, errors: ["fields has no answers"] };

  const formName = clean(rawFormName).replace(/\s+/g, " ");
  const joinedName = [pick(byKey, FIELDS.firstName), pick(byKey, FIELDS.lastName)].filter(Boolean).join(" ") || null;
  const email = pick(byKey, FIELDS.email);

  return {
    ok: true,
    submission: {
      entryId: submissionId,
      identity: identityOf(formName, fields),
      formName,
      name: joinedName ?? pick(byKey, FIELDS.fullName),
      email: email?.toLowerCase() ?? null,
      phone: pick(byKey, FIELDS.phone),
      message: pick(byKey, FIELDS.message),
      pageUrl: pageUrlOf(source),
      spam: false,
      fields,
      submittedAt: submittedAtOf(submittedAt, now),
    },
  };
}
