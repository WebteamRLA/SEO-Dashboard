import "server-only";
import type { DateRange } from "@/lib/date-range";
import { isOrganicLead, revenueByLead, summarizeRevenue, type LeadRevenue, type RevenueSummary } from "@/lib/domain/quickbooks";
import type { TrafficSegment } from "@/lib/traffic-segment";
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
      /** With the organic segment: every organic lead and the client it became, if any. */
      leads: LeadRevenue[] | null;
      currency: string;
      since: ISODate;
      fetchedAt: string;
    };

/**
 * Revenue from QuickBooks for the period, compared with the period before,
 * customers matched to leads. With the organic segment, only clients that match
 * a lead who found RLA through a search engine or an AI tool count.
 */
export async function getQuickBooksRevenue(range: DateRange, today: ISODate, segment: TrafficSegment = "all"): Promise<QuickBooksRevenue> {
  const user = await requireSessionUser();
  const canConnect = user.role === "admin";
  if (!quickBooksConfigured()) return { status: "not-configured" };
  const connection = await getConnection();
  if (!connection) return { status: "not-connected", canConnect };
  try {
    const [data, leads] = await Promise.all([fetchQuickBooksData(today), getLeads().catch(() => [] as Lead[])]);
    const organic = segment === "organic" ? leads.filter(isOrganicLead) : null;
    return {
      status: "ok",
      connection: { ...connection, companyName: connection.companyName ?? data.companyName },
      canConnect,
      summary: organic ? summarizeRevenue(data, range, today, organic, { matchedOnly: true }) : summarizeRevenue(data, range, today, leads),
      leads: organic ? revenueByLead(data, range, organic) : null,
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
