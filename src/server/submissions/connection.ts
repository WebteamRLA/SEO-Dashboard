import "server-only";
import { randomBytes } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import type { FormsConnectionView } from "@/lib/domain/website-forms";
import { createDb, releaseDb } from "@/server/db/client";
import { createSealer } from "@/server/secrets/seal";

/**
 * The secret the website's Fluent Forms webhook must send, kept in application_setting:
 *
 * - nothing saved: FLUENT_FORMS_WEBHOOK_SECRET in the server settings, as before;
 * - "secret": a secret an admin created on Settings › Integrations, encrypted;
 * - "off": an admin disconnected the website forms. Forms are refused, and
 *   the server settings do not take over until an admin switches back.
 */
const SETTING = "forms.webhook";
const { seal, unseal } = createSealer("fluent-forms-webhook-secret", "Website forms");

type Stored =
  | { mode: "off"; changedAt: string; changedBy: string }
  | { mode: "secret"; secret: string; createdAt: string; createdBy: string };

function parse(value: unknown): Stored | null {
  const row = value as { mode?: unknown; changedAt?: unknown; secret?: unknown; createdAt?: unknown } | null;
  if (row?.mode === "off" && typeof row.changedAt === "string") return row as Stored;
  if (row?.mode === "secret" && typeof row.secret === "string" && typeof row.createdAt === "string") return row as Stored;
  return null;
}

const publicView = (stored: Stored): FormsConnectionView =>
  stored.mode === "off"
    ? { mode: "off", changedAt: stored.changedAt, changedBy: stored.changedBy }
    : { mode: "secret", createdAt: stored.createdAt, createdBy: stored.createdBy };

/** Every form post reads the setting: a short memory keeps that off the database. */
const READ_TTL_MS = 15_000;
let memo: { at: number; value: Stored | null } | null = null;

async function read(fresh = false): Promise<Stored | null> {
  if (!fresh && memo && Date.now() - memo.at < READ_TTL_MS) return memo.value;
  const db = createDb();
  try {
    const row = await db.applicationSetting.findUnique({ where: { key: SETTING } });
    const value = row ? parse(row.value) : null;
    memo = { at: Date.now(), value };
    return value;
  } finally {
    await releaseDb(db);
  }
}

async function write(value: Stored | null): Promise<void> {
  const db = createDb();
  try {
    if (value) {
      const json = value as unknown as Prisma.InputJsonValue;
      await db.applicationSetting.upsert({ where: { key: SETTING }, create: { key: SETTING, value: json }, update: { value: json } });
    } else {
      await db.applicationSetting.deleteMany({ where: { key: SETTING } });
    }
  } finally {
    await releaseDb(db);
    memo = null;
  }
}

/** The saved setting with the secret decrypted, for the webhook. Null: nothing saved. */
export async function readFormsSetting(): Promise<{ mode: "off" } | { mode: "secret"; secret: string } | null> {
  const stored = await read();
  if (!stored) return null;
  return stored.mode === "off" ? { mode: "off" } : { mode: "secret", secret: unseal(stored.secret) };
}

export async function getFormsConnection(): Promise<FormsConnectionView | null> {
  const stored = await read(true);
  return stored ? publicView(stored) : null;
}

/** The secret created on the dashboard, for an admin to paste into Fluent Forms. Null when there is none. */
export async function revealFormsSecret(): Promise<string | null> {
  const stored = await read(true);
  return stored?.mode === "secret" ? unseal(stored.secret) : null;
}

/** Creates a new secret and starts requiring it at once. Returns it to show to the admin. */
export async function createFormsSecret(createdBy: string): Promise<string> {
  const secret = randomBytes(32).toString("base64url");
  await write({ mode: "secret", secret: seal(secret), createdAt: new Date().toISOString(), createdBy });
  return secret;
}

/** Refuses website forms until an admin connects them again. */
export async function disconnectForms(changedBy: string): Promise<void> {
  await write({ mode: "off", changedAt: new Date().toISOString(), changedBy });
}

/** Forgets the dashboard's secret and goes back to FLUENT_FORMS_WEBHOOK_SECRET. */
export async function revertFormsToServerSettings(): Promise<void> {
  await write(null);
}
