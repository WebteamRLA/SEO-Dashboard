import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { withLeadForm } from "@/lib/domain/website-forms";
import { createDb, releaseDb } from "@/server/db/client";

/**
 * The forms an admin marked as lead forms on Settings › Integrations › Website
 * forms, kept in application_setting by name. A new entry from one of them is
 * stored as a lead in First Contact, with a Teamwork card, without anyone tagging it.
 */
const SETTING = "forms.lead-forms";

interface Stored {
  forms: string[];
  changedAt: string;
  changedBy: string;
}

function parse(value: unknown): string[] {
  const forms = (value as { forms?: unknown } | null)?.forms;
  return Array.isArray(forms) ? forms.filter((form): form is string => typeof form === "string") : [];
}

/**
 * Every form post reads the list: a short memory keeps that off the database.
 * Other servers may use the old list for up to this long after a change.
 */
const READ_TTL_MS = 15_000;
let memo: { at: number; forms: string[] } | null = null;
/** Bumped by every save, so a read that started before it cannot store the old list. */
let generation = 0;

/** The lead forms' names. `fresh` skips the short memory (for Settings). */
export async function readLeadForms(fresh = false): Promise<string[]> {
  if (!fresh && memo && Date.now() - memo.at < READ_TTL_MS) return memo.forms;
  const started = generation;
  const db = createDb();
  try {
    const row = await db.applicationSetting.findUnique({ where: { key: SETTING } });
    const forms = row ? parse(row.value) : [];
    if (started === generation) memo = { at: Date.now(), forms };
    return forms;
  } finally {
    await releaseDb(db);
  }
}

/** Marks a form as a lead form, or stops treating it as one. Entries already received are not changed. */
export async function setLeadForm(name: string, on: boolean, changedBy: string): Promise<void> {
  const forms = withLeadForm(await readLeadForms(true), name, on);
  const value: Stored = { forms, changedAt: new Date().toISOString(), changedBy };
  const json = value as unknown as Prisma.InputJsonValue;
  const db = createDb();
  try {
    await db.applicationSetting.upsert({ where: { key: SETTING }, create: { key: SETTING, value: json }, update: { value: json } });
    generation += 1;
    memo = { at: Date.now(), forms };
  } finally {
    await releaseDb(db);
  }
}
