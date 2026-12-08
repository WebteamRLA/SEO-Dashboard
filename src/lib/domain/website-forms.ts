/** The address the website's Fluent Forms webhook feeds post to. /api/submissions/fluent-forms does the same. */
export const FORMS_WEBHOOK_PATH = "/api/leads/fluent-forms";

/** The address Elementor Pro Forms webhooks post to (Actions After Submit › Webhook). */
export const ELEMENTOR_WEBHOOK_PATH = "/api/leads/elementor";

/** Where admins change the website form webhook. */
export const FORMS_SETTINGS = "/settings/integrations/website-forms";

/** The name a form gets when its webhook sends none (see toSubmission). */
export const UNNAMED_FORM = "Website form";

/** A form the dashboard has received entries from. */
export interface ReceivedForm {
  name: string;
  entries: number;
  lastAt: string;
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
