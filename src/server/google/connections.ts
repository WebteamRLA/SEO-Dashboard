import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { GoogleConnection, GoogleSourceId, GoogleTarget } from "@/lib/domain/google-sources";
import { createDb, releaseDb } from "@/server/db/client";
import { createSealer } from "@/server/secrets/seal";
import { GoogleConfigError, getGa4PropertyId, getSearchConsoleSite } from "./config";
import { getGoogleOAuthConfig, listTargets, refreshAccessToken, revokeToken } from "./oauth";
import { serviceAccountToken } from "./service-account";

/**
 * Where Search Console and GA4 data come from, each kept in application_setting:
 *
 * - nothing saved: the service account in the server settings
 *   (GOOGLE_SERVICE_ACCOUNT_KEY, with GSC_SITE_URL or GA4_PROPERTY_ID), as before;
 * - "account": a Google account an admin connected on Settings › Integrations,
 *   with its refresh token encrypted, and the site or property they chose;
 * - "off": an admin disconnected it. The server settings do not take over
 *   again until an admin connects an account or switches back.
 */
const SOURCES: Record<GoogleSourceId, { setting: string; sealer: ReturnType<typeof createSealer>; label: string }> = {
  "search-console": {
    setting: "google.search-console",
    sealer: createSealer("google-search-console-tokens", "Search Console"),
    label: "Search Console",
  },
  analytics: {
    setting: "google.analytics",
    sealer: createSealer("google-analytics-tokens", "Google Analytics"),
    label: "Google Analytics",
  },
};

type StoredOff = Extract<GoogleConnection, { mode: "off" }>;
type StoredAccount = Extract<GoogleConnection, { mode: "account" }> & { refresh: string };
type Stored = StoredOff | StoredAccount;

function parse(value: unknown): Stored | null {
  const row = value as { mode?: unknown; changedAt?: unknown; refresh?: unknown; target?: unknown; site?: unknown; targetName?: unknown } | null;
  if (row?.mode === "off" && typeof row.changedAt === "string") return row as StoredOff;
  if (row?.mode === "account" && typeof row.refresh === "string") {
    // The first Search Console connections stored the site as `site`.
    const target = typeof row.target === "string" ? row.target : typeof row.site === "string" ? row.site : null;
    const targetName = typeof row.targetName === "string" ? row.targetName : null;
    return { ...(row as StoredAccount), target, targetName };
  }
  return null;
}

const publicView = (stored: Stored): GoogleConnection =>
  stored.mode === "off"
    ? { mode: "off", changedAt: stored.changedAt, changedBy: stored.changedBy }
    : {
        mode: "account",
        email: stored.email,
        target: stored.target,
        targetName: stored.targetName,
        connectedAt: stored.connectedAt,
        connectedBy: stored.connectedBy,
      };

/** Reports read the setting on every call: a short memory keeps that off the database. */
const READ_TTL_MS = 15_000;
const memo = new Map<GoogleSourceId, { at: number; value: Stored | null }>();

async function read(source: GoogleSourceId, fresh = false): Promise<Stored | null> {
  const remembered = memo.get(source);
  if (!fresh && remembered && Date.now() - remembered.at < READ_TTL_MS) return remembered.value;
  const db = createDb();
  try {
    const row = await db.applicationSetting.findUnique({ where: { key: SOURCES[source].setting } });
    const value = row ? parse(row.value) : null;
    memo.set(source, { at: Date.now(), value });
    return value;
  } finally {
    await releaseDb(db);
  }
}

async function write(source: GoogleSourceId, value: Stored | null): Promise<void> {
  const key = SOURCES[source].setting;
  const db = createDb();
  try {
    if (value) {
      const json = value as unknown as Prisma.InputJsonValue;
      await db.applicationSetting.upsert({ where: { key }, create: { key, value: json }, update: { value: json } });
    } else {
      await db.applicationSetting.deleteMany({ where: { key } });
    }
  } finally {
    await releaseDb(db);
    memo.delete(source);
  }
}

/** Access tokens for connected accounts, by sealed refresh token. Google keeps the refresh token unchanged. */
const accountTokens = new Map<string, { token: string; expiresAt: number }>();
const pendingTokens = new Map<string, Promise<{ token: string; expiresAt: number }>>();

async function accountToken(source: GoogleSourceId, stored: StoredAccount, fresh = false): Promise<string> {
  const key = stored.refresh;
  const cached = accountTokens.get(key);
  if (!fresh && cached && cached.expiresAt - Date.now() > 60_000) return cached.token;
  let pending = pendingTokens.get(key);
  if (!pending) {
    pending = refreshAccessToken(getGoogleOAuthConfig(), SOURCES[source].sealer.unseal(key)).finally(() => pendingTokens.delete(key));
    pendingTokens.set(key, pending);
  }
  const next = await pending;
  accountTokens.set(key, next);
  return next.token;
}

export async function getGoogleConnection(source: GoogleSourceId): Promise<GoogleConnection | null> {
  const stored = await read(source, true);
  return stored ? publicView(stored) : null;
}

export interface GoogleAccess {
  /** The Search Console site or the numeric GA4 property ID. */
  target: string;
  via: "service-account" | "google-account";
  /** A working access token; `fresh` skips the cached one (after a 401). */
  token: (fresh?: boolean) => Promise<string>;
}

/** A source's target and credentials. Throws GoogleConfigError when it is not connected. */
async function googleAccess(source: GoogleSourceId): Promise<GoogleAccess> {
  const stored = await read(source);
  const { label } = SOURCES[source];
  if (stored?.mode === "off") {
    throw new GoogleConfigError(`${label} was disconnected. An admin can connect it again in Settings › Integrations.`);
  }
  if (stored?.mode === "account") {
    if (!stored.target) {
      const noun = source === "search-console" ? "site" : "property";
      throw new GoogleConfigError(`${label} is connected, but no ${noun} is chosen yet. An admin can choose one in Settings › Integrations.`);
    }
    return { target: stored.target, via: "google-account", token: (fresh) => accountToken(source, stored, fresh) };
  }
  const target = source === "search-console" ? getSearchConsoleSite() : getGa4PropertyId();
  return { target, via: "service-account", token: serviceAccountToken };
}

/** Search Console's site (as Search Console names it, e.g. "sc-domain:example.com") and credentials. */
export async function searchConsoleAccess(): Promise<GoogleAccess & { site: string }> {
  const access = await googleAccess("search-console");
  return { ...access, site: access.target };
}

/** GA4's numeric property ID and credentials. */
export async function analyticsAccess(): Promise<GoogleAccess & { property: string }> {
  const access = await googleAccess("analytics");
  return { ...access, property: access.target };
}

/**
 * The website Site health tests for speed and crawls: the connected Search
 * Console site, otherwise GSC_SITE_URL. Those two checks do not read Search
 * Console, so they keep running when it is disconnected.
 */
export async function siteForChecks(): Promise<string> {
  const stored = await read("search-console");
  if (stored?.mode === "account" && stored.target) return stored.target;
  return getSearchConsoleSite();
}

/** The sites or properties the connected account can read, or null when no account is connected. */
export async function targetsForAccount(source: GoogleSourceId): Promise<GoogleTarget[] | null> {
  const stored = await read(source, true);
  if (stored?.mode !== "account") return null;
  return listTargets(source, await accountToken(source, stored));
}

const sameEmail = (a: string | null | undefined, b: string | null | undefined) => Boolean(a && b && a.toLowerCase() === b.toLowerCase());

/**
 * Cancels a stored account's access at Google, unless another source still
 * uses the same Google account: Google cancels the whole grant, so that
 * source would stop too. Null when nothing was cancelled.
 */
async function revokeStored(source: GoogleSourceId, stored: Stored | null): Promise<boolean | null> {
  if (stored?.mode !== "account") return null;
  for (const other of Object.keys(SOURCES) as GoogleSourceId[]) {
    if (other === source) continue;
    const theirs = await read(other, true).catch(() => null);
    if (theirs?.mode === "account" && sameEmail(theirs.email, stored.email)) return null;
  }
  try {
    return await revokeToken(SOURCES[source].sealer.unseal(stored.refresh));
  } catch {
    // The encryption secret changed: the local copy is gone either way.
    return false;
  }
}

/**
 * Saves the Google account an admin just approved. The previous account's
 * access is cancelled at Google when it was a different Google account:
 * cancelling the same account would cancel the new grant too.
 */
export async function saveAccount(
  source: GoogleSourceId,
  input: { email: string | null; target: string | null; targetName: string | null; connectedBy: string; refreshToken: string },
): Promise<void> {
  const previous = await read(source, true).catch(() => null);
  await write(source, {
    mode: "account",
    email: input.email,
    target: input.target,
    targetName: input.targetName,
    connectedAt: new Date().toISOString(),
    connectedBy: input.connectedBy,
    refresh: SOURCES[source].sealer.seal(input.refreshToken),
  });
  if (previous?.mode === "account" && previous.email && input.email && !sameEmail(previous.email, input.email)) {
    await revokeStored(source, previous);
  }
}

/** Picks which of the connected account's sites or properties the dashboard shows. */
export async function chooseTarget(source: GoogleSourceId, target: GoogleTarget): Promise<void> {
  const stored = await read(source, true);
  if (stored?.mode !== "account") throw new Error(`No Google account is connected to ${SOURCES[source].label}.`);
  await write(source, { ...stored, target: target.id, targetName: target.name });
}

/**
 * Turns a source off. A connected account's token is cancelled at Google:
 * `revoked` says whether Google confirmed it, and is null when nothing was
 * cancelled (the service account, whose access is managed in Search Console
 * or GA4 itself, or an account another source still uses).
 */
export async function disconnectSource(source: GoogleSourceId, changedBy: string): Promise<{ revoked: boolean | null }> {
  const previous = await read(source, true);
  await write(source, { mode: "off", changedAt: new Date().toISOString(), changedBy });
  return { revoked: await revokeStored(source, previous) };
}

/** Forgets any connected account and goes back to the service account in the server settings. */
export async function revertToServerSettings(source: GoogleSourceId): Promise<{ revoked: boolean | null }> {
  const previous = await read(source, true);
  await write(source, null);
  return { revoked: await revokeStored(source, previous) };
}
