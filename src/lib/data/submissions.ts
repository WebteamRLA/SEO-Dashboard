import "server-only";
import { submissionSourceOf } from "@/lib/domain/website-forms";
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

const COLUMNS = {
  id: true,
  entryKey: true,
  formName: true,
  submittedAt: true,
  spam: true,
  name: true,
  email: true,
  phone: true,
  message: true,
  pageUrl: true,
  fields: true,
  isLead: true,
  leadTaggedAt: true,
  leadTaggedBy: true,
  leadColumn: true,
  teamworkTaskId: true,
} as const;

type Row = { [K in keyof typeof COLUMNS]: unknown } & {
  entryKey: string;
  submittedAt: Date;
  leadTaggedAt: Date | null;
  fields: unknown;
};

/** The stored row as the app sees it: the entry key only tells which plugin sent it. */
function toSubmission<T extends Row>({ entryKey, ...row }: T) {
  return {
    ...row,
    source: submissionSourceOf(entryKey),
    submittedAt: row.submittedAt.toISOString(),
    leadTaggedAt: row.leadTaggedAt?.toISOString() ?? null,
    fields: toFields(row.fields),
  };
}

/**
 * Website form submissions, newest first, as received from the Fluent Forms
 * webhook (src/server/submissions/webhook.ts). `leadsOnly`: just the ones
 * tagged as leads, which are the Leads section.
 */
export async function getSubmissions({ leadsOnly = false }: { leadsOnly?: boolean } = {}): Promise<FormSubmission[]> {
  await requireSessionUser();
  const db = createDb();
  try {
    const rows = await db.formSubmission.findMany({
      where: leadsOnly ? { isLead: true } : undefined,
      orderBy: { submittedAt: "desc" },
      select: COLUMNS,
    });
    return rows.map(toSubmission);
  } finally {
    await releaseDb(db);
  }
}

/** One submission by id, for Server Actions that already checked the session. Null when it is gone. */
export async function findSubmission(id: string): Promise<FormSubmission | null> {
  const db = createDb();
  try {
    const row = await db.formSubmission.findUnique({ where: { id }, select: COLUMNS });
    return row ? toSubmission(row) : null;
  } finally {
    await releaseDb(db);
  }
}
