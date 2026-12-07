import "server-only";
import type { QuickBooksConfig } from "./config";

/** Intuit's OAuth 2.0 endpoints (the same for sandbox and production). */
const AUTHORIZE_URL = "https://appcenter.intuit.com/connect/oauth2";
const TOKEN_URL = "https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer";
const REVOKE_URL = "https://developer.api.intuit.com/v2/oauth2/tokens/revoke";
const SCOPE = "com.intuit.quickbooks.accounting";
const TIMEOUT_MS = 15_000;

export class QuickBooksAuthError extends Error {
  /** True when Intuit says the grant itself is gone (revoked in QuickBooks, or expired). */
  constructor(message: string, readonly rejected = false) {
    super(message);
  }
}

export interface TokenSet {
  accessToken: string;
  refreshToken: string;
  /** Epoch ms. */
  accessExpiresAt: number;
  refreshExpiresAt: number;
}

/** Where to send the admin to approve access. `state` is checked on the way back. */
export function authorizeUrl(config: QuickBooksConfig, state: string): string {
  const params = new URLSearchParams({
    client_id: config.clientId,
    response_type: "code",
    scope: SCOPE,
    redirect_uri: config.redirectUri,
    state,
  });
  return `${AUTHORIZE_URL}?${params}`;
}

const basic = (config: QuickBooksConfig) => `Basic ${Buffer.from(`${config.clientId}:${config.clientSecret}`).toString("base64")}`;

async function tokenCall(config: QuickBooksConfig, form: Record<string, string>): Promise<TokenSet> {
  let response: Response;
  try {
    response = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { Authorization: basic(config), Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(form),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch {
    throw new QuickBooksAuthError("Could not reach Intuit to sign in to QuickBooks.");
  }
  const json = (await response.json().catch(() => null)) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    x_refresh_token_expires_in?: number;
    error?: string;
  } | null;
  if (!response.ok || !json?.access_token || !json.refresh_token) {
    // Intuit's error code ("invalid_grant") never holds a token.
    throw new QuickBooksAuthError(
      json?.error === "invalid_grant"
        ? "QuickBooks access has expired or was revoked. Connect QuickBooks again."
        : `Intuit refused the QuickBooks sign-in (${response.status}${json?.error ? ` ${json.error}` : ""}).`,
      json?.error === "invalid_grant",
    );
  }
  const now = Date.now();
  return {
    accessToken: json.access_token,
    refreshToken: json.refresh_token,
    accessExpiresAt: now + (json.expires_in ?? 3600) * 1000,
    refreshExpiresAt: now + (json.x_refresh_token_expires_in ?? 100 * 86_400) * 1000,
  };
}

export function exchangeCode(config: QuickBooksConfig, code: string): Promise<TokenSet> {
  return tokenCall(config, { grant_type: "authorization_code", code, redirect_uri: config.redirectUri });
}

export function refreshTokens(config: QuickBooksConfig, refreshToken: string): Promise<TokenSet> {
  return tokenCall(config, { grant_type: "refresh_token", refresh_token: refreshToken });
}

/**
 * Tells Intuit to cancel the dashboard's access. Revoking the refresh token
 * also revokes its access tokens. True only when Intuit confirms it.
 */
export async function revokeToken(config: QuickBooksConfig, token: string): Promise<boolean> {
  const response = await fetch(REVOKE_URL, {
    method: "POST",
    headers: { Authorization: basic(config), Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  }).catch(() => null);
  return response?.ok ?? false;
}
