import "server-only";

/**
 * QuickBooks Online: an Intuit app (developer.intuit.com) with the Accounting
 * scope. Its keys live in .dev.vars locally and in Vercel. A QuickBooks admin
 * then connects the company once from the Revenue page; the dashboard only
 * reads.
 */

export class QuickBooksConfigError extends Error {}

/** The cookie that ties Intuit's answer to the browser that asked, so nobody else can finish the sign-in. */
export const STATE_COOKIE = "qbo_oauth_state";

/**
 * Where the admin goes after Intuit: the Revenue page by default, or the
 * QuickBooks connection page when the connection started there. Only these
 * fixed keys are accepted, never a free-form address.
 */
export const RETURN_COOKIE = "qbo_oauth_return";
export const RETURN_PATHS = { revenue: "/revenue", connect: "/quickbooks/connect" } as const;
export type ReturnKey = keyof typeof RETURN_PATHS;
export const toReturnKey = (value: string | null | undefined): ReturnKey => (value === "connect" ? "connect" : "revenue");

export interface QuickBooksConfig {
  clientId: string;
  clientSecret: string;
  environment: "sandbox" | "production";
  /** Must match a Redirect URI on the Intuit app exactly. */
  redirectUri: string;
  /** The Accounting API for this environment. */
  apiBase: string;
}

export function quickBooksConfigured(): boolean {
  return Boolean(process.env.QUICKBOOKS_CLIENT_ID?.trim() && process.env.QUICKBOOKS_CLIENT_SECRET?.trim());
}

export function getQuickBooksConfig(): QuickBooksConfig {
  const clientId = process.env.QUICKBOOKS_CLIENT_ID?.trim();
  const clientSecret = process.env.QUICKBOOKS_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    throw new QuickBooksConfigError("QuickBooks is not set up. Add QUICKBOOKS_CLIENT_ID and QUICKBOOKS_CLIENT_SECRET.");
  }
  const environment = process.env.QUICKBOOKS_ENVIRONMENT?.trim().toLowerCase() === "production" ? "production" : "sandbox";
  const site = process.env.BETTER_AUTH_URL?.trim().replace(/\/$/, "");
  const redirectUri = process.env.QUICKBOOKS_REDIRECT_URI?.trim() || (site ? `${site}/api/quickbooks/callback` : "");
  if (!redirectUri) throw new QuickBooksConfigError("QuickBooks needs QUICKBOOKS_REDIRECT_URI or BETTER_AUTH_URL to know its callback address.");
  return {
    clientId,
    clientSecret,
    environment,
    redirectUri,
    apiBase: environment === "production" ? "https://quickbooks.api.intuit.com" : "https://sandbox-quickbooks.api.intuit.com",
  };
}
