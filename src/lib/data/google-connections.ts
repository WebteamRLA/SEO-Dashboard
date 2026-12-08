import "server-only";
import type { GoogleConnection, GoogleSourceId, GoogleTarget } from "@/lib/domain/google-sources";
import { requireSessionUser } from "@/server/auth/session";
import { getGoogleConnection, targetsForAccount } from "@/server/google/connections";
import { googleOAuthConfigured } from "@/server/google/oauth";
import { normalizePropertyId } from "@/server/google/reports";
import { describeError } from "@/server/log";

export interface GoogleSourceSettings {
  canManage: boolean;
  /** Google sign-in keys are set, so a Google account can be connected. */
  canConnect: boolean;
  /** What the service account in the server settings reads, when it is fully set. */
  serverTarget: string | null;
  /** What was set on the dashboard; null when the server settings apply. */
  connection: GoogleConnection | null;
  /** The connected account's sites or properties, when an account is connected. */
  targets: { status: "ok"; list: GoogleTarget[] } | { status: "error"; message: string } | null;
}

function serverTarget(source: GoogleSourceId): string | null {
  if (!process.env.GOOGLE_SERVICE_ACCOUNT_KEY?.trim()) return null;
  if (source === "search-console") return process.env.GSC_SITE_URL?.trim() || null;
  const id = normalizePropertyId(process.env.GA4_PROPERTY_ID?.trim() ?? "");
  return id ? `Property ${id}` : null;
}

/** Settings › Integrations › Search Console or GA4: how it is connected and, for a Google account, what it can read. */
export async function getGoogleSourceSettings(source: GoogleSourceId): Promise<GoogleSourceSettings> {
  const user = await requireSessionUser();
  const connection = await getGoogleConnection(source);
  let targets: GoogleSourceSettings["targets"] = null;
  if (connection?.mode === "account") {
    try {
      targets = { status: "ok", list: (await targetsForAccount(source)) ?? [] };
    } catch (error) {
      console.error(`Listing what the connected ${source} account can read failed:`, describeError(error));
      targets = { status: "error", message: error instanceof Error ? error.message : "The account's list could not be loaded." };
    }
  }
  return { canManage: user.role === "admin", canConnect: googleOAuthConfigured(), serverTarget: serverTarget(source), connection, targets };
}
