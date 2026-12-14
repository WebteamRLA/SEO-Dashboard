import "server-only";
import { VISIT_SOURCE_KEY } from "@/lib/domain/visit-source";
import { parseVisitSource } from "@/lib/domain/visit-source-cookie";
import { submissionSourceOf } from "@/lib/domain/website-forms";
import type { FormSubmission, SubmissionField, VisitSource } from "@/lib/types";
import { requireSessionUser } from "@/server/auth/session";
import { createDb, releaseDb } from "@/server/db/client";
import { Prisma } from "@/generated/prisma/client";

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

type Db = ReturnType<typeof createDb>;

/**
 * How each entry's visitor reached the website, by entry id: the website adds
 * it to the webhook body (src/lib/domain/visit-source-snippet.ts), so it is
 * read from the stored body. Only that one key is read, not whole bodies.
 */
async function readVisitSources(db: Db, only?: { id?: string; leadsOnly?: boolean }): Promise<Map<string, VisitSource>> {
  const filters = [Prisma.sql`payload->>${VISIT_SOURCE_KEY}::text IS NOT NULL`];
  if (only?.id) filters.push(Prisma.sql`id = ${only.id}`);
  if (only?.leadsOnly) filters.push(Prisma.sql`is_lead = true`);
  const rows = await db.$queryRaw<{ id: string; visit: string | null }[]>`
    SELECT id, payload->>${VISIT_SOURCE_KEY}::text AS visit FROM form_submission WHERE ${Prisma.join(filters, " AND ")}`;
  const sources = new Map<string, VisitSource>();
  for (const row of rows) {
    const visit = parseVisitSource(row.visit);
    if (visit) sources.set(row.id, visit);
  }
  return sources;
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
    const [rows, visits] = await Promise.all([
      db.formSubmission.findMany({
        where: leadsOnly ? { isLead: true } : undefined,
        orderBy: { submittedAt: "desc" },
        select: COLUMNS,
      }),
      readVisitSources(db, { leadsOnly }),
    ]);
    return rows.map((row) => ({ ...toSubmission(row), visitSource: visits.get(row.id) ?? null }));
  } finally {
    await releaseDb(db);
  }
}

/** One submission by id, for Server Actions that already checked the session. Null when it is gone. */
export async function findSubmission(id: string): Promise<FormSubmission | null> {
  const db = createDb();
  try {
    const [row, visits] = await Promise.all([
      db.formSubmission.findUnique({ where: { id }, select: COLUMNS }),
      readVisitSources(db, { id }),
    ]);
    return row ? { ...toSubmission(row), visitSource: visits.get(row.id) ?? null } : null;
  } finally {
    await releaseDb(db);
  }
}
