import "server-only";
import {
  customHtmlWebhookAddress,
  elementorWebhookAddress,
  formNameKey,
  formsWebhookAddress,
  isLeadForm,
  priorityFinderWebhookAddress,
  UNNAMED_FORM,
  type FormsConnectionView,
  type ReceivedForm,
} from "@/lib/domain/website-forms";
import { requireSessionUser } from "@/server/auth/session";
import { createDb, releaseDb } from "@/server/db/client";
import { getFormsConnection } from "@/server/submissions/connection";
import { readLeadForms } from "@/server/submissions/lead-forms";

export interface FormsSettings {
  canManage: boolean;
  /** FLUENT_FORMS_WEBHOOK_SECRET is set. Never its value. */
  serverSecret: boolean;
  /** What was set on the dashboard; null when the server settings apply. */
  connection: FormsConnectionView | null;
  /** The webhook address to paste into Fluent Forms, when the dashboard's address is known. */
  webhookAddress: string | null;
  /** The webhook address to paste into Elementor Pro Forms. */
  elementorAddress: string | null;
  /** The address the website's custom HTML forms post to. */
  customHtmlAddress: string | null;
  lastSubmissionAt: string | null;
  /** Every form the dashboard has received, newest entry first, then lead forms that have sent nothing yet. */
  forms: ReceivedForm[];
}

/** Settings › Integrations › Website forms: where forms are sent and which secret they need. */
export async function getFormsSettings(): Promise<FormsSettings> {
  const user = await requireSessionUser();
  const db = createDb();
  try {
    const [connection, groups, elementorGroups, customHtmlGroups, priorityFinderGroups, leadForms] = await Promise.all([
      getFormsConnection(),
      db.formSubmission.groupBy({ by: ["formName"], _count: { _all: true }, _max: { submittedAt: true } }),
      db.formSubmission.groupBy({ by: ["formName"], where: { entryKey: { startsWith: "elementor:" } } }),
      db.formSubmission.groupBy({ by: ["formName"], where: { entryKey: { startsWith: "html:" } }, _count: { _all: true } }),
      db.formSubmission.groupBy({ by: ["formName"], where: { entryKey: { startsWith: "priority-finder:" } }, _count: { _all: true } }),
      readLeadForms(true),
    ]);
    const site = process.env.BETTER_AUTH_URL;
    const elementorForms = new Set(elementorGroups.map((group) => group.formName));
    const customHtmlCount = new Map(customHtmlGroups.map((group) => [group.formName, group._count._all]));
    const priorityFinderCount = new Map(priorityFinderGroups.map((group) => [group.formName, group._count._all]));
    const received: ReceivedForm[] = groups
      .filter((group) => group._max.submittedAt)
      // A name every entry of which came from a custom form (or the quiz) gets that address.
      .map((group) => ({
        group,
        customHtml: customHtmlCount.get(group.formName) === group._count._all,
        priorityFinder: priorityFinderCount.get(group.formName) === group._count._all,
      }))
      .map(({ group, customHtml, priorityFinder }) => ({
        name: group.formName,
        entries: group._count._all,
        lastAt: group._max.submittedAt!.toISOString(),
        leadForm: isLeadForm(group.formName, leadForms),
        // Elementor and custom forms send the form's name themselves; Fluent Forms is named by ?form=.
        address: priorityFinder
          ? priorityFinderWebhookAddress(site)
          : customHtml
            ? customHtmlWebhookAddress(site)
            : elementorForms.has(group.formName)
            ? elementorWebhookAddress(site)
            : formsWebhookAddress(site, group.formName === UNNAMED_FORM ? "" : group.formName),
      }))
      .sort((a, b) => b.lastAt!.localeCompare(a.lastAt!));
    const seen = new Set(received.map((form) => formNameKey(form.name)));
    const waiting: ReceivedForm[] = leadForms
      .filter((name) => !seen.has(formNameKey(name)))
      .map((name) => ({ name, entries: 0, lastAt: null, leadForm: true, address: null }));
    const forms = [...received, ...waiting];
    return {
      canManage: user.role === "admin",
      serverSecret: Boolean(process.env.FLUENT_FORMS_WEBHOOK_SECRET?.trim()),
      connection,
      webhookAddress: formsWebhookAddress(site),
      elementorAddress: elementorWebhookAddress(site),
      customHtmlAddress: customHtmlWebhookAddress(site),
      lastSubmissionAt: received[0]?.lastAt ?? null,
      forms,
    };
  } finally {
    await releaseDb(db);
  }
}
