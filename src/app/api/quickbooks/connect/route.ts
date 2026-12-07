import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { getSessionUser } from "@/server/auth/session";
import { getQuickBooksConfig, QuickBooksConfigError, STATE_COOKIE } from "@/server/quickbooks/config";
import { authorizeUrl } from "@/server/quickbooks/oauth";

/** "Connect QuickBooks": admins only. Sends the browser to Intuit to approve read access. */
export async function GET(request: Request) {
  const user = await getSessionUser();
  const back = new URL("/revenue", request.url);
  if (!user) return NextResponse.redirect(new URL("/login", request.url));
  if (user.role !== "admin") {
    back.searchParams.set("quickbooks", "admins-only");
    return NextResponse.redirect(back);
  }
  let url: string;
  try {
    url = authorizeUrl(getQuickBooksConfig(), "");
  } catch (error) {
    back.searchParams.set("quickbooks", error instanceof QuickBooksConfigError ? "not-configured" : "failed");
    return NextResponse.redirect(back);
  }
  const state = randomBytes(24).toString("base64url");
  const response = NextResponse.redirect(url.replace(/state=[^&]*/, `state=${state}`));
  response.cookies.set(STATE_COOKIE, state, {
    httpOnly: true,
    secure: new URL(request.url).protocol === "https:",
    sameSite: "lax",
    path: "/api/quickbooks",
    maxAge: 10 * 60,
  });
  return response;
}
