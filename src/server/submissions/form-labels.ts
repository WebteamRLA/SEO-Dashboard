import type { SubmissionField } from "@/lib/types";
import { answerLabel } from "./fluent-forms";

/**
 * Fluent Forms' webhook names answers by their field name ("input_text_2"), not
 * by the question the visitor saw. The questions are in the form's HTML on the
 * page it was sent from, so they are read from there. Pure, so it is
 * unit-tested; the page is fetched in relabel.ts.
 */

/** The form an entry came from, and the page to read its questions on. */
export interface FormOnPage {
  formId: string;
  pageUrl: string;
}

const MAX_LABEL_LENGTH = 300;

const hostOf = (url: URL) => url.hostname.toLowerCase().replace(/^www\./, "");

/**
 * Where to read the entry's questions, or null when the webhook did not say
 * which form it was, or the page is not on the RLA website: the server must
 * never fetch an address just because a form post named it.
 */
export function formOnPage(body: Record<string, unknown>, pageUrl: string | null, siteUrl: string): FormOnPage | null {
  const entry = body.__submission;
  const formId = typeof entry === "object" && entry !== null ? String((entry as { form_id?: unknown }).form_id ?? "") : "";
  if (!/^\d{1,9}$/.test(formId) || !pageUrl) return null;
  try {
    const page = new URL(pageUrl);
    const site = new URL(siteUrl);
    if (page.protocol !== "https:" || page.port || hostOf(page) !== hostOf(site)) return null;
    // Campaign parameters do not change the form.
    return { formId, pageUrl: `${page.origin}${page.pathname}` };
  } catch {
    return null;
  }
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function textOf(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&(?:#(\d{1,6})|#x([0-9a-f]{1,5})|([a-z]+));/gi, (whole, decimal?: string, hex?: string, name?: string) => {
      if (name) return ENTITIES[name.toLowerCase()] ?? whole;
      return String.fromCodePoint(decimal ? Number(decimal) : parseInt(hex!, 16));
    })
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_LABEL_LENGTH);
}

function attribute(attributes: string, name: string): string | null {
  const match = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(attributes);
  return match ? (match[1] ?? match[2] ?? "") : null;
}

/** The questions of one Fluent Form in a page's HTML, by field name. Empty when the form is not on the page. */
export function formLabels(html: string, formId: string): Map<string, string> {
  const start = html.search(new RegExp(`<form\\b[^>]*\\bdata-form_id=["']${formId}["']`, "i"));
  if (start < 0) return new Map();
  const end = html.indexOf("</form>", start);
  const form = html.slice(start, end < 0 ? undefined : end);

  const byInputId = new Map<string, string>();
  const found = new Map<string, Set<string>>();
  // A checkbox or radio question is a label tied to no input, just before its options.
  let groupLabel: string | null = null;
  for (const match of form.matchAll(/<label\b([^>]*)>([\s\S]*?)<\/label>|<(?:input|select|textarea)\b([^>]*)>/gi)) {
    const [, labelAttributes, labelHtml, directInput] = match;
    let input = directInput;
    if (labelAttributes !== undefined) {
      if (/ff-el-form-check-label/.test(labelAttributes)) {
        // One option: its own text is an answer, not the question.
        input = /<input\b([^>]*)>/i.exec(labelHtml ?? "")?.[1];
      } else {
        const text = textOf(labelHtml ?? "");
        const target = attribute(labelAttributes, "for");
        if (text && target && !byInputId.has(target)) byInputId.set(target, text);
        if (!target) groupLabel = text || null;
        continue;
      }
    }
    if (input === undefined || attribute(input, "type") === "hidden") continue;
    const key = attribute(input, "name")?.split("[")[0]?.trim().toLowerCase();
    if (!key) continue;
    const label = byInputId.get(attribute(input, "id") ?? "") ?? groupLabel;
    groupLabel = null;
    if (label) found.set(key, (found.get(key) ?? new Set()).add(label));
  }

  // "First name" and "Last name" arrive as one answer, so neither names it.
  return new Map([...found].flatMap(([key, labels]) => (labels.size === 1 ? [[key, [...labels][0]!] as const] : [])));
}

/** The answers under the questions the visitor saw. An answer whose question is not known keeps its label. */
export function relabelFields(
  fields: readonly SubmissionField[],
  body: Record<string, unknown>,
  labels: ReadonlyMap<string, string>,
): SubmissionField[] {
  const renamed = new Map<string, string>();
  for (const rawKey of Object.keys(body)) {
    const key = rawKey.trim().toLowerCase();
    const label = labels.get(key);
    if (label) renamed.set(answerLabel(key), label);
  }
  return fields.map((field) => ({ ...field, label: renamed.get(field.label) ?? field.label }));
}
