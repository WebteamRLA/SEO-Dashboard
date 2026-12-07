import "server-only";
import { fetchAccessToken, type AccessToken } from "./credentials";
import { getServiceAccount } from "./config";

let token: AccessToken | null = null;
let pendingToken: Promise<AccessToken> | null = null;

/**
 * The service account's access token (GOOGLE_SERVICE_ACCOUNT_KEY). One token
 * exchange at a time: parallel reports on a cold start share it. `fresh`
 * drops the cached token first, for when Google revoked it early (e.g. the key
 * was rotated).
 */
export async function serviceAccountToken(fresh = false): Promise<string> {
  if (fresh) token = null;
  if (token && token.expiresAt - Date.now() > 60_000) return token.token;
  pendingToken ??= fetchAccessToken(getServiceAccount()).finally(() => {
    pendingToken = null;
  });
  token = await pendingToken;
  return token.token;
}
