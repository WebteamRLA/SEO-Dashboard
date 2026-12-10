import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { SubmissionField } from "@/lib/types";
import { createSwrCache } from "@/server/cache/swr";
import { createDb, releaseDb } from "@/server/db/client";
import { describeError } from "@/server/log";
import { formLabels, relabelFields, type FormOnPage } from "./form-labels";

const PAGE_TIMEOUT_MS = 8_000;
/** Forms are edited rarely. */
const labelsCache = createSwrCache<Map<string, string>>({ freshMs: 10 * 60_000, staleMs: 60 * 60_000, failureMs: 30_000 });

async function loadLabels({ formId, pageUrl }: FormOnPage): Promise<Map<string, string>> {
  const response = await fetch(pageUrl, {
    headers: { Accept: "text/html" },
    signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`The form's page answered ${response.status}`);
  const labels = formLabels(await response.text(), formId);
  if (labels.size === 0) throw new Error(`Form ${formId} was not found on its page`);
  return labels;
}

/**
 * Stores the entry's answers under the questions the visitor saw. Never
 * throws: when the website cannot be read, the answers keep their field names.
 */
export async function relabelSubmission(
  id: string,
  form: FormOnPage,
  fields: readonly SubmissionField[],
  body: Record<string, unknown>,
): Promise<void> {
  try {
    const labels = await labelsCache(`${form.formId}|${form.pageUrl}`, () => loadLabels(form));
    const relabelled = relabelFields(fields, body, labels);
    const db = createDb();
    try {
      await db.formSubmission.updateMany({ where: { id }, data: { fields: relabelled as unknown as Prisma.InputJsonValue } });
    } finally {
      await releaseDb(db);
    }
  } catch (error) {
    console.error("Reading a form's questions from the website failed:", describeError(error));
  }
}
