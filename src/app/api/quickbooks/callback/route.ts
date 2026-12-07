import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSessionUser } from "@/server/auth/session";
import { describeError } from "@/server/log";
import { fetchCompanyName, forgetQuickBooksData } from "@/server/quickbooks/client";
import { getQuickBooksConfig, STATE_COOKIE } from "@/server/quickbooks/config";
import { saveConnection } from "@/server/quickbooks/connection";
import { exchangeCode } from "@/server/quickbooks/oauth";

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/**
 * Intuit sends the admin back here after they approve (or refuse) access.
 * The state must match the cookie set by /connect; the code is exchanged for
 * tokens, which are stored encrypted. Only an outcome word goes in the URL.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const back = new URL("/revenue", request.url);
  const finish = (outcome: string) => {
    back.searchParams.set("quickbooks", outcome);
    const response = NextResponse.redirect(back);
    response.cookies.set(STATE_COOKIE, "", { path: "/api/quickbooks", maxAge: 0 });
    return response;
  };

  const user = await getSessionUser();
  if (!user) return NextResponse.redirect(new URL("/login", request.url));
  if (user.role !== "admin") return finish("admins-only");
  if (url.searchParams.get("error")) return finish("refused");

  const expected = (await cookies()).get(STATE_COOKIE)?.value ?? "";
  const state = url.searchParams.get("state") ?? "";
  const code = url.searchParams.get("code");
  const realmId = url.searchParams.get("realmId");
  if (!expected || !same(state, expected)) return finish("expired");
  if (!code || !realmId || !/^\d{1,30}$/.test(realmId)) return finish("failed");

  try {
    const tokens = await exchangeCode(getQuickBooksConfig(), code);
    await saveConnection({ realmId, companyName: null, connectedBy: user.name, tokens });
    const companyName = await fetchCompanyName().catch(() => null);
    if (companyName) await saveConnection({ realmId, companyName, connectedBy: user.name, tokens });
    forgetQuickBooksData();
  } catch (error) {
    console.error("Connecting QuickBooks failed:", describeError(error));
    return finish("failed");
  }
  return finish("connected");
}
