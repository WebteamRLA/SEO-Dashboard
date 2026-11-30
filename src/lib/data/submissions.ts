import "server-only";
import type { FormSubmission, SubmissionField } from "@/lib/types";
import { requireSessionUser } from "@/server/auth/session";
import { createDb, releaseDb } from "@/server/db/client";

/** The stored answer list, keeping only well-formed entries. */
function toFields(value: unknown): SubmissionField[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) =>
    item && typeof item === "object" && typeof item.label === "string" && typeof item.value === "string"
      ? [{ label: item.label, value: item.value }]
      : [],
  );
}

/**
 * Every website form submission, newest first, as received from the Fluent
 * Forms webhook (src/server/submissions/webhook.ts).
 */
export async function getSubmissions(): Promise<FormSubmission[]> {
  await requireSessionUser();
  const db = createDb();
  try {
    const rows = await db.formSubmission.findMany({
      orderBy: { submittedAt: "desc" },
      select: {
        id: true,
        formName: true,
        submittedAt: true,
        spam: true,
        name: true,
        email: true,
        phone: true,
        message: true,
        pageUrl: true,
        fields: true,
      },
    });
    return rows.map((row) => ({
      ...row,
      submittedAt: row.submittedAt.toISOString(),
      fields: toFields(row.fields),
    }));
  } finally {
    await releaseDb(db);
  }
}
