import "server-only";
import type { DateRange } from "@/lib/date-range";
import { summarizeRevenue, type RevenueSummary } from "@/lib/domain/quickbooks";
import type { ISODate, Lead } from "@/lib/types";
import { requireSessionUser } from "@/server/auth/session";
import { describeError } from "@/server/log";
import { checkQuickBooksAccess, fetchQuickBooksData, type QuickBooksAccess } from "@/server/quickbooks/client";
import { quickBooksConfigured } from "@/server/quickbooks/config";
import { getConnection, QuickBooksNotConnectedError, type QuickBooksConnection } from "@/server/quickbooks/connection";
import { getLeads } from "./leads";

export type QuickBooksRevenue =
  | { status: "not-configured" }
  | { status: "not-connected"; canConnect: boolean }
  | { status: "error"; message: string; connection: QuickBooksConnection; canConnect: boolean }
  | {
      status: "ok";
      connection: QuickBooksConnection;
      canConnect: boolean;
      summary: RevenueSummary;
      currency: string;
      since: ISODate;
      fetchedAt: string;
    };

/** Revenue from QuickBooks for the period, compared with the period before, customers matched to leads. */
export async function getQuickBooksRevenue(range: DateRange, today: ISODate): Promise<QuickBooksRevenue> {
  const user = await requireSessionUser();
  const canConnect = user.role === "admin";
  if (!quickBooksConfigured()) return { status: "not-configured" };
  const connection = await getConnection();
  if (!connection) return { status: "not-connected", canConnect };
  try {
    const [data, leads] = await Promise.all([fetchQuickBooksData(today), getLeads().catch(() => [] as Lead[])]);
    return {
      status: "ok",
      connection: { ...connection, companyName: connection.companyName ?? data.companyName },
      canConnect,
      summary: summarizeRevenue(data, range, today, leads),
      currency: data.currency,
      since: data.since,
      fetchedAt: data.fetchedAt,
    };
  } catch (error) {
    if (error instanceof QuickBooksNotConnectedError) return { status: "not-connected", canConnect };
    console.error("QuickBooks revenue failed:", describeError(error));
    return { status: "error", message: error instanceof Error ? error.message : "QuickBooks could not be read.", connection, canConnect };
  }
}

export interface QuickBooksStatus {
  /** The Intuit app keys are set on this server. */
  configured: boolean;
  connection: QuickBooksConnection | null;
  /** Whether Intuit still accepts the stored connection; null when there is none. */
  access: QuickBooksAccess | null;
  /** Only admins connect and disconnect. */
  canManage: boolean;
}

/** The connection as the /quickbooks pages show it. Signed-in users only; never a token. */
export async function getQuickBooksStatus(): Promise<QuickBooksStatus> {
  const user = await requireSessionUser();
  const canManage = user.role === "admin";
  if (!quickBooksConfigured()) return { configured: false, connection: null, access: null, canManage };
  const connection = await getConnection();
  if (!connection) return { configured: true, connection: null, access: null, canManage };
  return { configured: true, connection, access: await checkQuickBooksAccess(), canManage };
}
