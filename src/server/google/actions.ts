"use server";

import { revalidatePath } from "next/cache";
import { GOOGLE_SOURCES, isGoogleSourceId } from "@/lib/domain/google-sources";
import { requireSessionUser } from "@/server/auth/session";
import { describeError } from "@/server/log";
import { chooseTarget, disconnectSource, revertToServerSettings, targetsForAccount } from "./connections";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

async function requireAdmin(): Promise<{ name: string } | null> {
  const user = await requireSessionUser();
  return user.role === "admin" ? user : null;
}

/**
 * Disconnects Search Console or GA4: its pages show "not connected" until an
 * admin connects it again. A connected Google account's access is cancelled
 * at Google unless the other source still uses it.
 */
export async function disconnectGoogleSource(source: unknown): Promise<Result<{ revoked: boolean | null }>> {
  if (!isGoogleSourceId(source)) return { ok: false, error: "Unknown Google source." };
  const { short } = GOOGLE_SOURCES[source];
  const admin = await requireAdmin();
  if (!admin) return { ok: false, error: `Only admins can disconnect ${short}.` };
  try {
    const { revoked } = await disconnectSource(source, admin.name);
    revalidatePath("/", "layout");
    return { ok: true, revoked };
  } catch (error) {
    console.error(`Disconnecting ${short} failed:`, describeError(error));
    return { ok: false, error: `${short} could not be disconnected. Try again.` };
  }
}

/** Shows one of the connected account's sites or properties. Only one Google lists for that account is accepted. */
export async function chooseGoogleTarget(source: unknown, id: unknown): Promise<Result> {
  if (!isGoogleSourceId(source) || typeof id !== "string") return { ok: false, error: "Unknown Google source." };
  const { short, target } = GOOGLE_SOURCES[source];
  const admin = await requireAdmin();
  if (!admin) return { ok: false, error: `Only admins can change ${short}.` };
  try {
    const targets = await targetsForAccount(source);
    if (!targets) return { ok: false, error: "Connect a Google account first." };
    const chosen = targets.find((entry) => entry.id === id);
    if (!chosen) return { ok: false, error: `That ${target.one} is not in the connected account's ${short}.` };
    await chooseTarget(source, chosen);
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (error) {
    console.error(`Choosing the ${short} ${target.one} failed:`, describeError(error));
    return { ok: false, error: `The ${target.one} could not be saved. Try again.` };
  }
}

const SERVER_KEYS = { "search-console": "GSC_SITE_URL", analytics: "GA4_PROPERTY_ID" } as const;

/** Goes back to the service account in the server settings, forgetting any connected account. */
export async function switchGoogleSourceToServer(source: unknown): Promise<Result<{ revoked: boolean | null }>> {
  if (!isGoogleSourceId(source)) return { ok: false, error: "Unknown Google source." };
  const { short } = GOOGLE_SOURCES[source];
  const admin = await requireAdmin();
  if (!admin) return { ok: false, error: `Only admins can change ${short}.` };
  if (!process.env.GOOGLE_SERVICE_ACCOUNT_KEY?.trim() || !process.env[SERVER_KEYS[source]]?.trim()) {
    return { ok: false, error: `The server settings have no ${short} service account.` };
  }
  try {
    const { revoked } = await revertToServerSettings(source);
    revalidatePath("/", "layout");
    return { ok: true, revoked };
  } catch (error) {
    console.error(`Switching ${short} to the server settings failed:`, describeError(error));
    return { ok: false, error: `${short} could not be switched. Try again.` };
  }
}
