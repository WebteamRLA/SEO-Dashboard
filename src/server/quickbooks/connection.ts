import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { createDb, releaseDb } from "@/server/db/client";
import { getQuickBooksConfig } from "./config";
import { refreshTokens, revokeToken, type TokenSet } from "./oauth";
import { seal, unseal } from "./seal";

/** The connected QuickBooks company, kept in application_setting with its tokens encrypted. */
const SETTING = "quickbooks.connection";

export class QuickBooksNotConnectedError extends Error {
  constructor() {
    super("QuickBooks is not connected yet.");
  }
}

interface StoredConnection {
  realmId: string;
  companyName: string | null;
  environment: "sandbox" | "production";
  connectedAt: string;
  connectedBy: string;
  access: string;
  accessExpiresAt: number;
  refresh: string;
  refreshExpiresAt: number;
}

/** What the page may show about the connection: never a token. */
export interface QuickBooksConnection {
  realmId: string;
  companyName: string | null;
  environment: "sandbox" | "production";
  connectedAt: string;
  connectedBy: string;
  /** When the connection lapses unless the dashboard is used before then. */
  refreshExpiresAt: string;
}

function parse(value: unknown): StoredConnection | null {
  const row = value as Partial<StoredConnection> | null;
  return row && typeof row.realmId === "string" && typeof row.access === "string" && typeof row.refresh === "string"
    ? (row as StoredConnection)
    : null;
}

async function read(): Promise<StoredConnection | null> {
  const db = createDb();
  try {
    const row = await db.applicationSetting.findUnique({ where: { key: SETTING } });
    return row ? parse(row.value) : null;
  } finally {
    await releaseDb(db);
  }
}

const publicView = (stored: StoredConnection): QuickBooksConnection => ({
  realmId: stored.realmId,
  companyName: stored.companyName,
  environment: stored.environment,
  connectedAt: stored.connectedAt,
  connectedBy: stored.connectedBy,
  refreshExpiresAt: new Date(stored.refreshExpiresAt).toISOString(),
});

export async function getConnection(): Promise<QuickBooksConnection | null> {
  const stored = await read();
  return stored ? publicView(stored) : null;
}

function toStored(base: Omit<StoredConnection, "access" | "refresh" | "accessExpiresAt" | "refreshExpiresAt">, tokens: TokenSet): StoredConnection {
  return {
    ...base,
    access: seal(tokens.accessToken),
    accessExpiresAt: tokens.accessExpiresAt,
    refresh: seal(tokens.refreshToken),
    refreshExpiresAt: tokens.refreshExpiresAt,
  };
}

/** Saves a new connection after the admin approved it at Intuit. */
export async function saveConnection(input: {
  realmId: string;
  companyName: string | null;
  connectedBy: string;
  tokens: TokenSet;
}): Promise<void> {
  const stored = toStored(
    {
      realmId: input.realmId,
      companyName: input.companyName,
      environment: getQuickBooksConfig().environment,
      connectedAt: new Date().toISOString(),
      connectedBy: input.connectedBy,
    },
    input.tokens,
  );
  const value = stored as unknown as Prisma.InputJsonValue;
  const db = createDb();
  try {
    await db.applicationSetting.upsert({ where: { key: SETTING }, create: { key: SETTING, value }, update: { value } });
  } finally {
    await releaseDb(db);
  }
}

/**
 * Forgets the connection and tells Intuit to cancel its tokens. Runs under the
 * same lock as a token refresh, so a refresh in flight finishes first and the
 * newest refresh token is the one revoked. Returns null when nothing was
 * connected, otherwise whether Intuit confirmed the revocation.
 */
export async function deleteConnection(): Promise<{ revoked: boolean } | null> {
  const db = createDb();
  let stored: StoredConnection | null;
  try {
    stored = await db.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(hashtext('quickbooks:refresh'))) AS lock`;
        const row = await tx.applicationSetting.findUnique({ where: { key: SETTING } });
        await tx.applicationSetting.deleteMany({ where: { key: SETTING } });
        return row ? parse(row.value) : null;
      },
      { timeout: 20_000 },
    );
  } finally {
    await releaseDb(db);
  }
  if (!stored) return null;
  try {
    return { revoked: await revokeToken(getQuickBooksConfig(), unseal(stored.refresh)) };
  } catch {
    // Keys removed or the encryption secret changed: the local copy is gone either way.
    return { revoked: false };
  }
}

/** An access token is good for an hour; one with less than this left is refreshed first. */
const EARLY_MS = 2 * 60_000;

/**
 * A working access token and the company it is for. Refreshes when needed,
 * one server at a time (a transaction-scoped advisory lock), and saves the
 * new tokens: Intuit may hand out a new refresh token on any refresh.
 */
export async function accessFor(): Promise<{ token: string; realmId: string }> {
  const stored = await read();
  if (!stored) throw new QuickBooksNotConnectedError();
  if (stored.accessExpiresAt - Date.now() > EARLY_MS) return { token: unseal(stored.access), realmId: stored.realmId };

  const db = createDb();
  try {
    return await db.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(hashtext('quickbooks:refresh'))) AS lock`;
        const row = await tx.applicationSetting.findUnique({ where: { key: SETTING } });
        const current = row ? parse(row.value) : null;
        if (!current) throw new QuickBooksNotConnectedError();
        // Another request refreshed while this one waited.
        if (current.accessExpiresAt - Date.now() > EARLY_MS) return { token: unseal(current.access), realmId: current.realmId };
        const tokens = await refreshTokens(getQuickBooksConfig(), unseal(current.refresh));
        const next = toStored(current, tokens);
        await tx.applicationSetting.update({ where: { key: SETTING }, data: { value: next as unknown as Prisma.InputJsonValue } });
        return { token: tokens.accessToken, realmId: current.realmId };
      },
      { timeout: 20_000 },
    );
  } finally {
    await releaseDb(db);
  }
}
