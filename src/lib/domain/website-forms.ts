import type { SubmissionSource } from "@/lib/types";
/** The address the website's Fluent Forms webhook feeds post to. /api/submissions/fluent-forms does the same. */
export const FORMS_WEBHOOK_PATH = "/api/leads/fluent-forms";

/** The address Elementor Pro Forms webhooks post to (Actions After Submit › Webhook). */
export const ELEMENTOR_WEBHOOK_PATH = "/api/leads/elementor";

/** The address the website's own custom HTML forms post to, from the site's server. */
export const CUSTOM_HTML_WEBHOOK_PATH = "/api/leads/html";

/** The address the SaaS Growth Priority Finder quiz posts to, from the visitor's browser. */
export const PRIORITY_FINDER_WEBHOOK_PATH = "/api/leads/priority-finder";

/** Where admins change the website form webhook. */
export const FORMS_SETTINGS = "/settings/integrations/website-forms";

/** The name a form gets when its webhook sends none (see toSubmission). */
export const UNNAMED_FORM = "Website form";

/** Who "tagged" a lead that came in through a lead form, as shown in Leads' "Tagged by". */
export const AUTO_LEAD_TAGGER = "Lead form (automatic)";

/** The most lead forms kept. More than the website will ever have. */
export const MAX_LEAD_FORMS = 200;

/** A form the dashboard has received entries from, or one marked as a lead form before its first entry. */
/** Each form plugin's name, as the Submissions filter shows it. */
export const SUBMISSION_SOURCE_LABEL: Record<SubmissionSource, string> = {
  "fluent-forms": "Fluent Forms",
  elementor: "Elementor Forms",
  "custom-html": "Custom Forms",
  "priority-finder": "Priority Finder",
  other: "Other",
};

/** The plugin that sent an entry, read from its stored key (src/server/submissions/webhook.ts). */
export function submissionSourceOf(entryKey: string): SubmissionSource {
  if (entryKey.startsWith("fluentforms:")) return "fluent-forms";
  if (entryKey.startsWith("elementor:")) return "elementor";
  if (entryKey.startsWith("html:")) return "custom-html";
  if (entryKey.startsWith("priority-finder:")) return "priority-finder";
  return "other";
}

export interface ReceivedForm {
  name: string;
  entries: number;
  /** Null for a lead form that has sent nothing yet. */
  lastAt: string | null;
  /** New entries from it go straight to Leads › First Contact. */
  leadForm: boolean;
  /** Its webhook address (Fluent Forms, Elementor, custom forms or the Priority Finder), or null when unknown. */
  address: string | null;
}

/** Form names compare without case or extra spaces: "Contact  form " is "Contact Form". */
export function formNameKey(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

/** A form name as typed by an admin, tidied, or null when it cannot name a form. */
export function cleanFormName(name: unknown): string | null {
  if (typeof name !== "string") return null;
  const tidy = name.trim().replace(/\s+/g, " ").slice(0, 200);
  return tidy && formNameKey(tidy) !== formNameKey(UNNAMED_FORM) ? tidy : null;
}

/** Whether `formName` is one of the lead forms. */
export function isLeadForm(formName: string, leadForms: readonly string[]): boolean {
  const key = formNameKey(formName);
  return leadForms.some((name) => formNameKey(name) === key);
}

/** The lead forms with `name` switched on or off. Switching on again keeps the newest spelling. */
export function withLeadForm(leadForms: readonly string[], name: string, on: boolean): string[] {
  const rest = leadForms.filter((form) => formNameKey(form) !== formNameKey(name));
  return on ? [...rest, name].slice(-MAX_LEAD_FORMS) : rest;
}

/** The form webhook's secret as set on the dashboard, as pages may see it: never the secret. */
export type FormsConnectionView =
  | { mode: "off"; changedAt: string; changedBy: string }
  | { mode: "secret"; createdAt: string; createdBy: string };

/**
 * The webhook address for one form, named with ?form= because Fluent Forms
 * does not send the form's title. Null when the dashboard's own address is unknown.
 */
export function formsWebhookAddress(site: string | undefined, formName = ""): string | null {
  const base = site?.trim().replace(/\/+$/, "");
  if (!base || !/^https?:\/\//.test(base)) return null;
  const name = formName.trim();
  return `${base}${FORMS_WEBHOOK_PATH}${name ? `?form=${encodeURIComponent(name)}` : ""}`;
}

/** The Elementor webhook address. Elementor sends the form's name, so it needs no ?form=. */
export function elementorWebhookAddress(site: string | undefined): string | null {
  const base = site?.trim().replace(/\/+$/, "");
  if (!base || !/^https?:\/\//.test(base)) return null;
  return `${base}${ELEMENTOR_WEBHOOK_PATH}`;
}

/** The custom HTML forms' webhook address. Every custom form uses it, and names itself in the body. */
export function customHtmlWebhookAddress(site: string | undefined): string | null {
  const base = site?.trim().replace(/\/+$/, "");
  if (!base || !/^https?:\/\//.test(base)) return null;
  return `${base}${CUSTOM_HTML_WEBHOOK_PATH}`;
}

/** The Priority Finder quiz's address. Only the quiz posts to it, from the origins in PRIORITY_FINDER_ORIGINS. */
export function priorityFinderWebhookAddress(site: string | undefined): string | null {
  const base = site?.trim().replace(/\/+$/, "");
  if (!base || !/^https?:\/\//.test(base)) return null;
  return `${base}${PRIORITY_FINDER_WEBHOOK_PATH}`;
}
