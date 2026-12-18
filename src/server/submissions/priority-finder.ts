import { parseCustomHtmlSubmission, type CustomHtmlParse } from "./custom-html";

/**
 * The "SaaS Growth Priority Finder" quiz: a separate app, framed on the
 * website's pages, that posts each finished quiz from the visitor's browser.
 *
 * Pure, so it is unit-tested. A browser cannot hold the webhook secret, so the
 * endpoint (see webhook.ts) trusts only the origins in PRIORITY_FINDER_ORIGINS
 * and accepts this one form only:
 *
 *   {
 *     "submission_id": "<UUID made in the browser at submit time>",
 *     "source": "https://rightleftagency.com/some-page/",   // optional
 *     "submitted_at": "2026-12-11T09:30:00Z",               // optional
 *     "fields": { "Full Name": "...", "Email": "...", ... }  // FIELD_NAMES only
 *   }
 *
 * Besides the quiz's answers, it may send how the visitor reached the site, under
 * TRAFFIC_FIELD_NAMES, all optional: "Referrer" (the page that sent the visitor to
 * the website: the website page's document.referrer, not the quiz frame's),
 * "Landing Page" (the first page they saw), and the UTM tags of that visit. A
 * lead's source is read from them when the person gave no answer to "How did you
 * find us?" (see src/lib/domain/submission-lead.ts).
 *
 * The form's name is fixed here, never read from the body, so the endpoint
 * cannot post into another form (a lead form in particular). Fields not in
 * FIELD_NAMES are dropped. `source` and `submitted_at` are read as for a
 * custom HTML form.
 */

export const PRIORITY_FINDER_FORM_NAME = "SaaS Growth Priority Finder";

/** The quiz's answers. */
const ANSWER_FIELD_NAMES = [
  "Full Name",
  "Email",
  "Company Website",
  "MRR Range",
  "Overall Score",
  "Score Label",
  "Bottleneck Category",
  "Recommended Focus",
  "Action Steps",
] as const;

/** How the visitor reached the website. Named as the website's other forms name them. */
const TRAFFIC_FIELD_NAMES = ["Referrer", "Landing Page", "UTM Source", "UTM Medium", "UTM Campaign", "UTM Term", "UTM Content"] as const;

/** The fields kept, in the order they are shown. */
const FIELD_NAMES = [...ANSWER_FIELD_NAMES, ...TRAFFIC_FIELD_NAMES] as const;

const REQUIRED_FIELDS = ["Full Name", "Email"] as const;

/** A hidden field people never see. A bot that fills it is answered "ok", and nothing is stored. */
const HONEYPOT_FIELD = "website_url_hp";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const hasAnswer = (value: unknown) => (typeof value === "string" && value.trim() !== "") || typeof value === "number";

/** The quiz's answers, without the fields it does not send. */
function keptFields(fields: Record<string, unknown>): Record<string, unknown> {
  const kept: Record<string, unknown> = {};
  for (const name of FIELD_NAMES) if (Object.hasOwn(fields, name)) kept[name] = fields[name];
  return kept;
}

/** The body as stored: only what the quiz sends, under the fixed form name. */
export function priorityFinderPayload(body: Record<string, unknown>): Record<string, unknown> {
  return {
    submission_id: body.submission_id,
    form_name: PRIORITY_FINDER_FORM_NAME,
    source: body.source,
    submitted_at: body.submitted_at,
    fields: isRecord(body.fields) ? keptFields(body.fields) : {},
  };
}

/** The honeypot field was filled in: a bot, not a visitor. */
export function honeypotFilled(body: Record<string, unknown>): boolean {
  const value = isRecord(body.fields) ? body.fields[HONEYPOT_FIELD] : undefined;
  return value !== undefined && value !== null && String(value).trim() !== "";
}

/** Builds the submission from a finished quiz, or lists what is wrong with the body. */
export function parsePriorityFinderSubmission(body: Record<string, unknown>, now = new Date()): CustomHtmlParse {
  const errors: string[] = [];
  const id = body.submission_id;
  const idIsUuid = typeof id === "string" && UUID.test(id.trim());
  if (!idIsUuid) errors.push("submission_id must be a UUID");
  if (isRecord(body.fields)) {
    for (const name of REQUIRED_FIELDS) if (!hasAnswer(body.fields[name])) errors.push(`fields.${name} is required`);
  } else {
    errors.push("fields must be an object of field names and answers");
  }

  const parsed = parseCustomHtmlSubmission(priorityFinderPayload(body), now);
  if (parsed.ok && errors.length === 0) return parsed;
  // The problems found above are named once, in the quiz's own words.
  const more = parsed.ok
    ? []
    : parsed.errors.filter((error) => !(error.startsWith("submission_id ") && !idIsUuid) && error !== "fields has no answers");
  return { ok: false, errors: [...errors, ...more] };
}

/**
 * The origins allowed to post, from PRIORITY_FINDER_ORIGINS: comma-separated
 * http(s) origins such as https://quiz.example.com. Anything else, "null"
 * included, is ignored. A trailing slash is forgiven.
 */
export function allowedOrigins(setting: string | undefined): string[] {
  const origins: string[] = [];
  for (const entry of (setting ?? "").split(",")) {
    const text = entry.trim();
    if (!text) continue;
    let url: URL;
    try {
      url = new URL(text);
    } catch {
      continue;
    }
    const bare = url.pathname === "/" && !url.search && !url.hash && !url.username && !url.password;
    if ((url.protocol === "https:" || url.protocol === "http:") && bare) origins.push(url.origin);
  }
  return origins;
}

/** What a browser needs to let an allowed origin post here. */
export function corsHeaders(origin: string): Record<string, string> {
  return {
    "access-control-allow-origin": origin,
    vary: "Origin",
    "access-control-allow-methods": "POST, OPTIONS",
    "access-control-allow-headers": "content-type",
    "access-control-max-age": "86400",
  };
}
