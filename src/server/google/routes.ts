import "server-only";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { GOOGLE_SOURCES, type GoogleSourceId } from "@/lib/domain/google-sources";
import { getSessionUser } from "@/server/auth/session";
import { describeError } from "@/server/log";
import { getGoogleConnection, saveAccount } from "./connections";
import { normalizePropertyId } from "./reports";
import {
  authorizeUrl,
  exchangeCode,
  getGoogleOAuthConfig,
  GoogleOAuthConfigError,
  listTargets,
  routeBase,
  ScopeMissingError,
  STATE_COOKIE,
} from "./oauth";

/** Outcomes travel back as ?google=<outcome>: a fixed word, never a token or message. */
const OUTCOME_PARAM = "google";

function cookieOptions(request: Request, source: GoogleSourceId) {
  return {
    httpOnly: true,
    secure: new URL(request.url).protocol === "https:",
    sameSite: "lax",
    path: routeBase(source),
    maxAge: 10 * 60,
  } as const;
}

/**
 * GET /api/google/<source>/connect, admins only: sends the browser to Google
 * to approve read-only access to that source. Google sends it back to
 * ../callback.
 */
export function connectHandler(source: GoogleSourceId) {
  return async function GET(request: Request) {
    const user = await getSessionUser();
    if (!user) return NextResponse.redirect(new URL("/login", request.url));
    const back = new URL(GOOGLE_SOURCES[source].settingsPath, request.url);
    if (user.role !== "admin") {
      back.searchParams.set(OUTCOME_PARAM, "admins-only");
      return NextResponse.redirect(back);
    }
    const state = randomBytes(24).toString("base64url");
    let url: string;
    try {
      url = authorizeUrl(getGoogleOAuthConfig(), source, state);
    } catch (error) {
      back.searchParams.set(OUTCOME_PARAM, error instanceof GoogleOAuthConfigError ? "not-configured" : "failed");
      return NextResponse.redirect(back);
    }
    const response = NextResponse.redirect(url);
    response.cookies.set(STATE_COOKIE, state, cookieOptions(request, source));
    return response;
  };
}

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** The site or property shown before connecting, so it stays chosen if the new account can read it. */
async function shownBefore(source: GoogleSourceId): Promise<string | null> {
  const current = await getGoogleConnection(source).catch(() => null);
  if (current?.mode === "account") return current.target;
  return source === "search-console"
    ? process.env.GSC_SITE_URL?.trim() || null
    : normalizePropertyId(process.env.GA4_PROPERTY_ID?.trim() ?? "");
}

/**
 * GET /api/google/<source>/callback: Google sends the admin back here after
 * they approve (or refuse) access. The state must match the cookie set by
 * ../connect. The token is stored encrypted, and the site or property is
 * picked for them when the choice is obvious: the one shown before, or the
 * account's only one.
 */
export function callbackHandler(source: GoogleSourceId) {
  return async function GET(request: Request) {
    const url = new URL(request.url);
    const jar = await cookies();
    const back = new URL(GOOGLE_SOURCES[source].settingsPath, request.url);
    const finish = (outcome: string) => {
      back.searchParams.set(OUTCOME_PARAM, outcome);
      const response = NextResponse.redirect(back);
      response.cookies.set(STATE_COOKIE, "", { path: routeBase(source), maxAge: 0 });
      return response;
    };

    const user = await getSessionUser();
    if (!user) return NextResponse.redirect(new URL("/login", request.url));
    if (user.role !== "admin") return finish("admins-only");
    if (url.searchParams.get("error")) return finish("refused");

    const expected = jar.get(STATE_COOKIE)?.value ?? "";
    const state = url.searchParams.get("state") ?? "";
    const code = url.searchParams.get("code");
    if (!expected || !same(state, expected)) return finish("expired");
    if (!code) return finish("failed");

    try {
      const granted = await exchangeCode(getGoogleOAuthConfig(), source, code);
      const targets = await listTargets(source, granted.accessToken).catch((error) => {
        console.error(`Listing ${GOOGLE_SOURCES[source].short} for a new connection failed:`, describeError(error));
        return null;
      });
      const before = await shownBefore(source);
      const target = targets ? (targets.find((entry) => entry.id === before) ?? (targets.length === 1 ? targets[0]! : null)) : null;
      await saveAccount(source, {
        email: granted.email,
        target: target?.id ?? null,
        targetName: target?.name ?? null,
        connectedBy: user.name,
        refreshToken: granted.refreshToken,
      });
      return finish(target ? "connected" : targets?.length === 0 ? "nothing-to-choose" : "choose");
    } catch (error) {
      if (error instanceof ScopeMissingError) return finish("scope-missing");
      console.error(`Connecting ${GOOGLE_SOURCES[source].short} failed:`, describeError(error));
      return finish("failed");
    }
  };
}
