import "server-only";
import { elementorWebhookAddress, formsWebhookAddress, type FormsConnectionView, type ReceivedForm } from "@/lib/domain/website-forms";
import { requireSessionUser } from "@/server/auth/session";
import { createDb, releaseDb } from "@/server/db/client";
import { getFormsConnection } from "@/server/submissions/connection";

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
  lastSubmissionAt: string | null;
  /** Every form the dashboard has received, newest entry first. */
  forms: ReceivedForm[];
}

/** Settings › Integration › Website forms: where forms are sent and which secret they need. */
export async function getFormsSettings(): Promise<FormsSettings> {
  const user = await requireSessionUser();
  const db = createDb();
  try {
    const [connection, groups] = await Promise.all([
      getFormsConnection(),
      db.formSubmission.groupBy({ by: ["formName"], _count: { _all: true }, _max: { submittedAt: true } }),
    ]);
    const forms = groups
      .filter((group) => group._max.submittedAt)
      .map((group) => ({ name: group.formName, entries: group._count._all, lastAt: group._max.submittedAt!.toISOString() }))
      .sort((a, b) => b.lastAt.localeCompare(a.lastAt));
    return {
      canManage: user.role === "admin",
      serverSecret: Boolean(process.env.FLUENT_FORMS_WEBHOOK_SECRET?.trim()),
      connection,
      webhookAddress: formsWebhookAddress(process.env.BETTER_AUTH_URL),
      elementorAddress: elementorWebhookAddress(process.env.BETTER_AUTH_URL),
      lastSubmissionAt: forms[0]?.lastAt ?? null,
      forms,
    };
  } finally {
    await releaseDb(db);
  }
}
