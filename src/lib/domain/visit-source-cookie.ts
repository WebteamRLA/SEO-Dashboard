import { z } from "zod";
import type { ISODateTime, VisitSource, VisitTouch } from "@/lib/types";
import { nameSource, siteOf, VISIT_SOURCE_KEY } from "./visit-source";

/**
 * Reads the website's visit-source cookie, as the website adds it to a form
 * entry (see visit-source-snippet.ts). Pure, so it is unit-tested. Kept apart
 * from visit-source.ts so the browser never loads zod.
 */

const MAX_TEXT = 300;
const text = z
  .string()
  .max(2000)
  .transform((value) => value.replace(/\u0000/g, "").trim().slice(0, MAX_TEXT) || null)
  .nullish();

/** One arrival as the website's script writes it (see visit-source-snippet.ts). */
const rawTouch = z.object({
  src: text,
  med: text,
  cmp: text,
  ref: text,
  click: text,
  page: text,
  at: text,
});

const rawVisitSource = z.object({
  v: z.literal(1),
  first: rawTouch,
  last: rawTouch,
});

type RawTouch = z.infer<typeof rawTouch>;

function isoOrNull(value: string | null | undefined): ISODateTime | null {
  if (!value) return null;
  const time = Date.parse(value);
  return Number.isNaN(time) ? null : (new Date(time).toISOString() as ISODateTime);
}

/** A landing page as a path: "/seo-services/?utm_source=x" → "/seo-services/". */
function pathOf(value: string | null | undefined): string | null {
  if (!value) return null;
  const path = value.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]*/i, "").replace(/[?#].*$/, "");
  return path.startsWith("/") ? path : null;
}

function toTouch(raw: RawTouch): VisitTouch {
  const named = nameSource({ source: raw.src, medium: raw.med, referrer: raw.ref, click: raw.click });
  return {
    ...named,
    landingPage: pathOf(raw.page),
    referrer: siteOf(raw.ref) || null,
    utmSource: raw.src ?? null,
    utmMedium: raw.med ?? null,
    utmCampaign: raw.cmp ?? null,
    at: isoOrNull(raw.at),
  };
}

/**
 * The visit source in a stored webhook body, or null when the body has none
 * or it is not the script's shape. The visitor's browser wrote it, so it is
 * checked, cut short and never trusted for more than a label.
 */
export function visitSourceFromPayload(payload: unknown): VisitSource | null {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) return null;
  return parseVisitSource((payload as Record<string, unknown>)[VISIT_SOURCE_KEY]);
}

/** The cookie's value, as text (how the website sends it) or already parsed. */
export function parseVisitSource(value: unknown): VisitSource | null {
  let data = value;
  if (typeof value === "string") {
    if (value.length > 8000) return null;
    try {
      data = JSON.parse(value);
    } catch {
      return null;
    }
  }
  const parsed = rawVisitSource.safeParse(data);
  if (!parsed.success) return null;
  return { first: toTouch(parsed.data.first), last: toTouch(parsed.data.last) };
}
