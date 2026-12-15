import "server-only";
import { addDays } from "@/lib/date-range";
import type { QbCustomer, QbData, QbInvoice, QbReceipt } from "@/lib/domain/quickbooks";
import type { ISODate } from "@/lib/types";
import { createSwrCache } from "@/server/cache/swr";
import { getQuickBooksConfig } from "./config";
import { accessFor } from "./connection";
import { QuickBooksAuthError } from "./oauth";

/** Read-only calls to the QuickBooks Online Accounting API. */

export class QuickBooksRequestError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

const MINOR_VERSION = "75";
const TIMEOUT_MS = 15_000;
const PAGE = 1000;
/** Receipts and invoices are read this far back: a 12-month chart plus the year before for comparisons. */
const HISTORY_DAYS = 2 * 366;

async function get<T>(path: string): Promise<T> {
  const config = getQuickBooksConfig();
  const { token, realmId } = await accessFor();
  const separator = path.includes("?") ? "&" : "?";
  let response: Response;
  try {
    response = await fetch(`${config.apiBase}/v3/company/${realmId}${path}${separator}minorversion=${MINOR_VERSION}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (error) {
    throw new QuickBooksRequestError(error instanceof Error && error.name === "TimeoutError" ? "QuickBooks did not respond in time." : "Could not reach QuickBooks.");
  }
  const json = (await response.json().catch(() => null)) as (T & { Fault?: { Error?: { Message?: string; Detail?: string }[] } }) | null;
  if (!response.ok || !json) {
    const fault = json?.Fault?.Error?.[0];
    throw new QuickBooksRequestError(`QuickBooks returned ${response.status}${fault?.Message ? `: ${fault.Message}` : ""}.`, response.status);
  }
  return json;
}

/** Every row of a query, page by page. */
async function queryAll<T>(entity: string, where = ""): Promise<T[]> {
  const rows: T[] = [];
  for (let start = 1; ; start += PAGE) {
    const sql = `SELECT * FROM ${entity}${where ? ` WHERE ${where}` : ""} STARTPOSITION ${start} MAXRESULTS ${PAGE}`;
    const json = await get<{ QueryResponse?: Record<string, unknown> }>(`/query?query=${encodeURIComponent(sql)}`);
    const page = (json.QueryResponse?.[entity] as T[] | undefined) ?? [];
    rows.push(...page);
    if (page.length < PAGE) return rows;
  }
}

interface Ref {
  value?: string;
  name?: string;
}

const money = (value: unknown) => (typeof value === "number" ? value : Number(value) || 0);

async function load(today: ISODate): Promise<QbData> {
  const since = addDays(today, -HISTORY_DAYS);
  const dated = `TxnDate >= '${since}'`;
  const [company, customers, payments, salesReceipts, invoices] = await Promise.all([
    get<{ CompanyInfo?: { CompanyName?: string } }>(`/companyinfo/${(await accessFor()).realmId}`).catch(() => null),
    queryAll<{
      Id: string;
      DisplayName?: string;
      CompanyName?: string;
      GivenName?: string;
      FamilyName?: string;
      PrimaryEmailAddr?: { Address?: string };
      CurrencyRef?: Ref;
    }>("Customer"),
    queryAll<{ Id: string; TxnDate: string; TotalAmt?: number; CustomerRef?: Ref; CurrencyRef?: Ref }>("Payment", dated),
    queryAll<{ Id: string; TxnDate: string; TotalAmt?: number; CustomerRef?: Ref; CurrencyRef?: Ref }>("SalesReceipt", dated),
    queryAll<{ Id: string; DocNumber?: string; TxnDate: string; DueDate?: string; TotalAmt?: number; Balance?: number; CustomerRef?: Ref }>("Invoice", dated),
  ]);

  const receipts: QbReceipt[] = [
    ...payments.map((row) => ({ id: `p${row.Id}`, kind: "payment" as const, date: row.TxnDate, amount: money(row.TotalAmt), customerId: row.CustomerRef?.value ?? null, customerName: row.CustomerRef?.name ?? null })),
    ...salesReceipts.map((row) => ({ id: `s${row.Id}`, kind: "sales-receipt" as const, date: row.TxnDate, amount: money(row.TotalAmt), customerId: row.CustomerRef?.value ?? null, customerName: row.CustomerRef?.name ?? null })),
  ];
  const currency = payments[0]?.CurrencyRef?.value ?? salesReceipts[0]?.CurrencyRef?.value ?? customers[0]?.CurrencyRef?.value ?? "USD";
  return {
    companyName: company?.CompanyInfo?.CompanyName ?? null,
    currency,
    customers: customers.map<QbCustomer>((row) => ({
      id: row.Id,
      name: row.DisplayName ?? row.CompanyName ?? `Customer ${row.Id}`,
      company: row.CompanyName ?? null,
      contact: [row.GivenName, row.FamilyName].filter(Boolean).join(" ").trim() || null,
      email: row.PrimaryEmailAddr?.Address ?? null,
    })),
    receipts,
    invoices: invoices.map<QbInvoice>((row) => ({
      id: row.Id,
      number: row.DocNumber ?? null,
      date: row.TxnDate,
      dueDate: row.DueDate ?? null,
      total: money(row.TotalAmt),
      balance: money(row.Balance),
      customerId: row.CustomerRef?.value ?? null,
      customerName: row.CustomerRef?.name ?? null,
    })),
    since,
    fetchedAt: new Date().toISOString(),
  };
}

/** Books change slowly: read at most every 10 minutes, older data shown while it refreshes. */
const cache = createSwrCache<QbData>({ freshMs: 10 * 60_000, staleMs: 6 * 60 * 60_000, failureMs: 60_000 });

/** Bumped on connect and disconnect, so the next read starts fresh on this server. */
let generation = 0;

export function fetchQuickBooksData(today: ISODate): Promise<QbData> {
  return cache(`qbo|${generation}|${today}`, () => load(today));
}

/** The company name, right after connecting. */
export async function fetchCompanyName(): Promise<string | null> {
  const { realmId } = await accessFor();
  const json = await get<{ CompanyInfo?: { CompanyName?: string } }>(`/companyinfo/${realmId}`).catch(() => null);
  return json?.CompanyInfo?.CompanyName ?? null;
}

/**
 * Whether Intuit still accepts the stored connection: "rejected" when it was
 * disconnected inside QuickBooks or its refresh token expired, "unreachable"
 * when Intuit could not be asked right now. Reads only the company record.
 */
export type QuickBooksAccess = "active" | "rejected" | "unreachable";

export async function checkQuickBooksAccess(): Promise<QuickBooksAccess> {
  try {
    const { realmId } = await accessFor();
    await get(`/companyinfo/${realmId}`);
    return "active";
  } catch (error) {
    if (error instanceof QuickBooksAuthError && error.rejected) return "rejected";
    if (error instanceof QuickBooksRequestError && error.status === 401) return "rejected";
    return "unreachable";
  }
}

/** After connecting or disconnecting, the next page load reads QuickBooks again. */
export function forgetQuickBooksData(): void {
  generation += 1;
}
