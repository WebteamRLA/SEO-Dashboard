import "server-only";
import type { GoogleSourceId, GoogleTarget } from "@/lib/domain/google-sources";

/**
 * Connecting Search Console or GA4 with a Google account (OAuth 2.0), instead
 * of the service account in the server settings. Uses the same Google OAuth
 * client as sign-in (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET). Its redirect
 * URIs must include <BETTER_AUTH_URL>/api/google/<source>/callback for each
 * source: search-console and analytics.
 */

const AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const SITES_URL = "https://www.googleapis.com/webmasters/v3/sites";
const ACCOUNT_SUMMARIES_URL = "https://analyticsadmin.googleapis.com/v1beta/accountSummaries";
const TIMEOUT_MS = 15_000;

export const SCOPES: Record<GoogleSourceId, string> = {
  "search-console": "https://www.googleapis.com/auth/webmasters.readonly",
  analytics: "https://www.googleapis.com/auth/analytics.readonly",
};

/** The routes for a source: /api/google/<source>/connect and /callback. Also the state cookie's path. */
export const routeBase = (source: GoogleSourceId) => `/api/google/${source}`;

/** The cookie that ties Google's answer to the browser that asked. */
export const STATE_COOKIE = "google_oauth_state";

export class GoogleOAuthConfigError extends Error {}

export class GoogleOAuthError extends Error {
  /** True when Google says the grant itself is gone (revoked in the Google account, or expired). */
  constructor(message: string, readonly rejected = false) {
    super(message);
    this.name = "GoogleOAuthError";
  }
}

export interface GoogleOAuthConfig {
  clientId: string;
  clientSecret: string;
  /** Google's own site address, without a trailing slash. */
  site: string;
}

export function googleOAuthConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim() && process.env.BETTER_AUTH_URL?.trim());
}

export function getGoogleOAuthConfig(): GoogleOAuthConfig {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  const site = process.env.BETTER_AUTH_URL?.trim().replace(/\/$/, "");
  if (!clientId || !clientSecret || !site) {
    throw new GoogleOAuthConfigError("Google sign-in keys (GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, BETTER_AUTH_URL) are not set.");
  }
  return { clientId, clientSecret, site };
}

export const redirectUri = (config: GoogleOAuthConfig, source: GoogleSourceId) => `${config.site}${routeBase(source)}/callback`;

/**
 * Where to send the admin to approve read-only access to one source.
 * `prompt=consent` makes Google hand out a refresh token every time, and
 * `select_account` lets someone with several Google accounts pick one.
 */
export function authorizeUrl(config: GoogleOAuthConfig, source: GoogleSourceId, state: string): string {
  const params = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: redirectUri(config, source),
    response_type: "code",
    scope: `openid email ${SCOPES[source]}`,
    access_type: "offline",
    prompt: "consent select_account",
    include_granted_scopes: "false",
    state,
  });
  return `${AUTHORIZE_URL}?${params}`;
}

interface TokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  id_token?: string;
  error?: string;
}

async function tokenCall(config: GoogleOAuthConfig, form: Record<string, string>): Promise<TokenResponse> {
  let response: Response;
  try {
    response = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, ...form }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch {
    throw new GoogleOAuthError("Could not reach Google to sign in.");
  }
  const json = (await response.json().catch(() => null)) as TokenResponse | null;
  if (!response.ok || !json?.access_token) {
    // Google's error code ("invalid_grant") never holds a token.
    throw new GoogleOAuthError(
      json?.error === "invalid_grant"
        ? "Google no longer accepts the connected Google account. An admin can connect it again in Settings › Integrations."
        : `Google refused the sign-in (${response.status}${json?.error ? ` ${json.error}` : ""}).`,
      json?.error === "invalid_grant",
    );
  }
  return json;
}

/**
 * The email in Google's ID token. The token came straight from Google's token
 * endpoint over TLS, so its payload is read without checking the signature.
 */
export function emailFromIdToken(idToken: string | undefined): string | null {
  const payload = idToken?.split(".")[1];
  if (!payload) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { email?: unknown };
    return typeof claims.email === "string" ? claims.email : null;
  } catch {
    return null;
  }
}

/** Google lets people untick scopes on the consent screen: true only if `scope` was granted. */
export function grantsScope(granted: string | undefined, scope: string): boolean {
  return (granted ?? "").split(/\s+/).includes(scope);
}

export interface GrantedAccount {
  email: string | null;
  refreshToken: string;
  accessToken: string;
}

export class ScopeMissingError extends Error {}

/** Exchanges the code Google sent back for tokens. */
export async function exchangeCode(config: GoogleOAuthConfig, source: GoogleSourceId, code: string): Promise<GrantedAccount> {
  const json = await tokenCall(config, { grant_type: "authorization_code", code, redirect_uri: redirectUri(config, source) });
  if (!grantsScope(json.scope, SCOPES[source])) {
    // Not kept: cancel what was granted, so nothing is left behind.
    await revokeToken(json.refresh_token ?? json.access_token!);
    throw new ScopeMissingError("The read-only access was not granted.");
  }
  if (!json.refresh_token) throw new GoogleOAuthError("Google did not return a lasting token.");
  return { email: emailFromIdToken(json.id_token), refreshToken: json.refresh_token, accessToken: json.access_token! };
}

/** A new one-hour access token. Google keeps the same refresh token. */
export async function refreshAccessToken(config: GoogleOAuthConfig, refreshToken: string): Promise<{ token: string; expiresAt: number }> {
  const json = await tokenCall(config, { grant_type: "refresh_token", refresh_token: refreshToken });
  return { token: json.access_token!, expiresAt: Date.now() + (json.expires_in ?? 3600) * 1000 };
}

/**
 * Tells Google to cancel the dashboard's access for that Google account.
 * True only when Google confirms it. Google cancels the whole grant to this
 * OAuth client, so that person sees Google's consent screen again the next
 * time they sign in to the dashboard.
 */
export async function revokeToken(token: string): Promise<boolean> {
  const response = await fetch(REVOKE_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ token }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  }).catch(() => null);
  return response?.ok ?? false;
}

async function getJson(service: string, url: string, accessToken: string): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch {
    throw new GoogleOAuthError(`Could not reach ${service}.`);
  }
  const json = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
  if (!response.ok) {
    const message = json?.error?.message ?? "";
    if (response.status === 403 && /has not been used|is disabled/i.test(message)) {
      throw new GoogleOAuthError(`${service} is not turned on in the Google Cloud project. Enable it under APIs & Services > Library.`);
    }
    throw new GoogleOAuthError(`${service} did not answer (${response.status}${message ? `: ${message}` : ""}).`);
  }
  return json;
}

const PERMISSION: Record<string, string> = {
  siteOwner: "Owner",
  siteFullUser: "Full user",
  siteRestrictedUser: "Restricted user",
};

/** Search Console's sites, by address. "Unverified" entries cannot be read and are left out. */
export function usableSites(json: unknown): GoogleTarget[] {
  const entries = (json as { siteEntry?: unknown } | null)?.siteEntry;
  if (!Array.isArray(entries)) return [];
  return entries
    .filter(
      (entry): entry is { siteUrl: string; permissionLevel: string } =>
        typeof entry?.siteUrl === "string" && typeof entry?.permissionLevel === "string" && entry.permissionLevel !== "siteUnverifiedUser",
    )
    .map(({ siteUrl, permissionLevel }) => {
      // Search Console names a domain property "sc-domain:example.com"; people know it as the domain.
      const domain = /^sc-domain:(.+)$/i.exec(siteUrl)?.[1];
      const kind = domain ? "Domain property" : "URL-prefix property";
      return { id: siteUrl, name: domain ?? siteUrl, detail: `${kind} · ${PERMISSION[permissionLevel] ?? permissionLevel}` };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Every Search Console site the connected account can read. */
export async function listSites(accessToken: string): Promise<GoogleTarget[]> {
  return usableSites(await getJson("The Search Console API", SITES_URL, accessToken));
}

interface AccountSummaries {
  accountSummaries?: { displayName?: unknown; propertySummaries?: { property?: unknown; displayName?: unknown }[] }[];
  nextPageToken?: string;
}

/** GA4 properties from the Admin API's account summaries, by name, with their numeric ID. */
export function usableProperties(pages: unknown[]): GoogleTarget[] {
  const targets: GoogleTarget[] = [];
  for (const page of pages) {
    for (const account of (page as AccountSummaries | null)?.accountSummaries ?? []) {
      const accountName = typeof account.displayName === "string" ? account.displayName : "GA4 account";
      for (const property of account.propertySummaries ?? []) {
        const id = typeof property.property === "string" ? /^properties\/(\d+)$/.exec(property.property)?.[1] : undefined;
        if (!id) continue;
        const name = typeof property.displayName === "string" && property.displayName ? property.displayName : `Property ${id}`;
        targets.push({ id, name, detail: `${accountName} · ID ${id}` });
      }
    }
  }
  return targets.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

/** Every GA4 property the connected account can read. Needs the Google Analytics Admin API. */
export async function listProperties(accessToken: string): Promise<GoogleTarget[]> {
  const pages: unknown[] = [];
  let pageToken = "";
  // 200 per page; ten pages is far more than any one person sees.
  for (let i = 0; i < 10; i += 1) {
    const url = `${ACCOUNT_SUMMARIES_URL}?pageSize=200${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`;
    const page = (await getJson("The Google Analytics Admin API", url, accessToken)) as AccountSummaries;
    pages.push(page);
    pageToken = page?.nextPageToken ?? "";
    if (!pageToken) break;
  }
  return usableProperties(pages);
}

export function listTargets(source: GoogleSourceId, accessToken: string): Promise<GoogleTarget[]> {
  return source === "search-console" ? listSites(accessToken) : listProperties(accessToken);
}
