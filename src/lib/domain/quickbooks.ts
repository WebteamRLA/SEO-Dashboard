/**
 * QuickBooks data as the dashboard uses it, and the pure maths on it: revenue
 * counts when money is received (payments and sales receipts, by their date),
 * open invoices are what is still owed. Tested in quickbooks.test.ts.
 */
import { isWithin, previousRange, type DateRange } from "@/lib/date-range";
import type { ISODate, ISODateTime, Lead, LeadSource, MonthKey } from "@/lib/types";
import { leadColumn } from "./lead-columns";
import { sourceForAnswer } from "./submission-lead";

export interface QbCustomer {
  id: string;
  name: string;
  company: string | null;
  /** The contact person: QuickBooks' given and family name. */
  contact: string | null;
  /** QuickBooks allows several, separated by commas. */
  email: string | null;
}

/** Money received: a payment against invoices, or a sales receipt (paid on the spot). */
export interface QbReceipt {
  id: string;
  kind: "payment" | "sales-receipt";
  date: ISODate;
  amount: number;
  customerId: string | null;
  customerName: string | null;
}

export interface QbInvoice {
  id: string;
  number: string | null;
  date: ISODate;
  dueDate: ISODate | null;
  total: number;
  /** Still owed. 0 once paid. */
  balance: number;
  customerId: string | null;
  customerName: string | null;
}

export interface QbData {
  companyName: string | null;
  currency: string;
  customers: QbCustomer[];
  receipts: QbReceipt[];
  invoices: QbInvoice[];
  /** Receipts and invoices are read from this date on. */
  since: ISODate;
  fetchedAt: string;
}

export interface CustomerRevenue {
  id: string;
  name: string;
  /** Received in the period. */
  period: number;
  /** Received since `since`: as near to lifetime as the dashboard reads. */
  total: number;
  /** The lead this customer came from, when one matches by email or company name. */
  source: LeadSource | null;
}

export interface RevenueSummary {
  received: number;
  previousReceived: number;
  payingCustomers: number;
  /** Open balance on all invoices, whatever their date. */
  outstanding: number;
  overdue: number;
  overdueCount: number;
  /** Money received per calendar month, oldest first, ending with the period's last month. */
  months: { month: MonthKey; amount: number }[];
  customers: CustomerRevenue[];
  /** Revenue in the period by the matched lead's source; "Not matched" for customers no lead matches. */
  bySource: { source: LeadSource | "Not matched"; amount: number }[];
}

const round = (value: number) => Math.round(value * 100) / 100;
const normalise = (text: string | null | undefined) =>
  (text ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(inc|llc|ltd|co|corp|corporation|company|the)\b/g, "")
    .trim();

/** A lead's name without the price the team adds to card titles: "Acme - $6k/mo" is "acme". */
const normaliseLead = (text: string | null | undefined) => normalise((text ?? "").replace(/\s+[-–—]\s*~?\$.*$/, ""));

const emailsOf = (text: string | null | undefined) =>
  (text ?? "")
    .split(/[,;\s]+/)
    .map((email) => email.trim().toLowerCase())
    .filter((email) => email.includes("@"));

/**
 * The lead a customer came from: the same email first, then the same company
 * or name (the customer's display name, company or contact person against the
 * lead's person or company).
 */
export function matchLead(customer: QbCustomer, leads: readonly Lead[]): Lead | null {
  const emails = emailsOf(customer.email);
  if (emails.length > 0) {
    const byEmail = leads.find((lead) => emailsOf(lead.email).some((email) => emails.includes(email)));
    if (byEmail) return byEmail;
  }
  const names = [customer.company, customer.name, customer.contact].map(normalise).filter(Boolean);
  if (names.length === 0) return null;
  return leads.find((lead) => [lead.company, lead.name].map(normaliseLead).some((name) => name && names.includes(name))) ?? null;
}

/** What counts as organic: the team tags these "Organic (Search)" and "Organic (AI)" in Teamwork. */
const ORGANIC_SOURCES: readonly LeadSource[] = ["Organic Search", "AI Search"];

/** An entry the team made to try a form: named "test", or "TEST - please ignore". */
const isTestLead = (lead: Lead) => [lead.name, lead.company].some((text) => /^test\s*($|[-–—])/i.test(text?.trim() ?? ""));

/**
 * A lead that found RLA through a search engine or an AI tool: its "How did
 * you find us?" answer says so (Google, Bing, ChatGPT), or its source does (a
 * Teamwork card's tag, where there is no answer). Test and spam entries never count.
 */
export function isOrganicLead(lead: Lead): boolean {
  if (lead.stage === "spam" || isTestLead(lead)) return false;
  return [sourceForAnswer(lead.attribution.heardFrom), lead.attribution.source].some((source) => ORGANIC_SOURCES.includes(source));
}

const monthOf = (date: ISODate): MonthKey => date.slice(0, 7);

function lastMonths(endMonth: MonthKey, count: number): MonthKey[] {
  const [year, month] = endMonth.split("-").map(Number) as [number, number];
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(Date.UTC(year, month - 1 - (count - 1 - index), 1));
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
  });
}

/**
 * The revenue summary for a period. With `matchedOnly`, only clients that match
 * one of `leads` count, in every figure; pass the leads of one kind (organic)
 * to see the money they brought.
 */
export function summarizeRevenue(
  data: QbData,
  range: DateRange,
  today: ISODate,
  leads: readonly Lead[],
  { matchedOnly = false }: { matchedOnly?: boolean } = {},
): RevenueSummary {
  const customerById = new Map(data.customers.map((customer) => [customer.id, customer]));
  const matched = new Map<string, boolean>();
  const kept = (customerId: string | null) => {
    if (!matchedOnly) return true;
    if (!customerId) return false;
    if (!matched.has(customerId)) {
      const customer = customerById.get(customerId);
      matched.set(customerId, customer ? matchLead(customer, leads) !== null : false);
    }
    return matched.get(customerId) ?? false;
  };
  const receipts = data.receipts.filter((receipt) => kept(receipt.customerId));
  const invoices = data.invoices.filter((invoice) => kept(invoice.customerId));

  const previous = previousRange(range);
  const inPeriod = receipts.filter((receipt) => isWithin(receipt.date, range));
  const received = round(inPeriod.reduce((sum, receipt) => sum + receipt.amount, 0));
  const previousReceived = round(receipts.filter((receipt) => isWithin(receipt.date, previous)).reduce((sum, receipt) => sum + receipt.amount, 0));

  const open = invoices.filter((invoice) => invoice.balance > 0);
  const late = open.filter((invoice) => invoice.dueDate !== null && invoice.dueDate < today);

  const byMonth = new Map<MonthKey, number>();
  for (const receipt of receipts) byMonth.set(monthOf(receipt.date), (byMonth.get(monthOf(receipt.date)) ?? 0) + receipt.amount);
  const endMonth = monthOf(range.to < today ? range.to : today);

  const rows = new Map<string, CustomerRevenue>();
  for (const receipt of receipts) {
    const key = receipt.customerId ?? `name:${receipt.customerName ?? "Unknown"}`;
    const customer = receipt.customerId ? customerById.get(receipt.customerId) : undefined;
    const row = rows.get(key) ?? {
      id: key,
      name: customer?.name ?? receipt.customerName ?? "Unknown customer",
      period: 0,
      total: 0,
      source: customer ? (matchLead(customer, leads)?.attribution.source ?? null) : null,
    };
    row.total += receipt.amount;
    if (isWithin(receipt.date, range)) row.period += receipt.amount;
    rows.set(key, row);
  }
  const customers = [...rows.values()]
    .map((row) => ({ ...row, period: round(row.period), total: round(row.total) }))
    .sort((a, b) => b.period - a.period || b.total - a.total || a.name.localeCompare(b.name));

  const sources = new Map<LeadSource | "Not matched", number>();
  for (const row of customers) {
    if (row.period <= 0) continue;
    const source = row.source ?? "Not matched";
    sources.set(source, (sources.get(source) ?? 0) + row.period);
  }

  return {
    received,
    previousReceived,
    payingCustomers: new Set(inPeriod.map((receipt) => receipt.customerId ?? receipt.customerName)).size,
    outstanding: round(open.reduce((sum, invoice) => sum + invoice.balance, 0)),
    overdue: round(late.reduce((sum, invoice) => sum + invoice.balance, 0)),
    overdueCount: late.length,
    months: lastMonths(endMonth, 12).map((month) => ({ month, amount: round(byMonth.get(month) ?? 0) })),
    customers,
    bySource: [...sources].map(([source, amount]) => ({ source, amount: round(amount) })).sort((a, b) => b.amount - a.amount),
  };
}

export type LeadOutcome = "won" | "open" | "lost";

/** A lead and the QuickBooks client it matches, with the money that client paid. */
export interface LeadRevenue {
  leadId: string;
  name: string;
  company: string | null;
  /** Their own answer to "How did you find us?", else the source. */
  answer: string;
  outcome: LeadOutcome;
  /** Its column on the Leads board: "Sent Quote". */
  stage: string;
  submittedAt: ISODateTime | null;
  /** The QuickBooks client this lead became; null when none matches. */
  client: { id: string; name: string } | null;
  /** Received from that client in the period. */
  period: number;
  /** Received from that client since the books are read. */
  total: number;
}

/**
 * Every lead with the QuickBooks client it matches (by the same rule as
 * matchLead) and what that client paid: paying leads first, by total, then
 * matched ones, then the rest, newest first.
 */
export function revenueByLead(data: QbData, range: DateRange, leads: readonly Lead[]): LeadRevenue[] {
  const paid = new Map<string, { period: number; total: number }>();
  for (const receipt of data.receipts) {
    if (!receipt.customerId) continue;
    const row = paid.get(receipt.customerId) ?? { period: 0, total: 0 };
    row.total += receipt.amount;
    if (isWithin(receipt.date, range)) row.period += receipt.amount;
    paid.set(receipt.customerId, row);
  }
  // The customer each lead became; one that has paid more wins.
  const clientOf = new Map<string, QbCustomer>();
  for (const customer of data.customers) {
    for (const lead of leads) {
      if (matchLead(customer, [lead]) === null) continue;
      const current = clientOf.get(lead.id);
      if (!current || (paid.get(customer.id)?.total ?? 0) > (paid.get(current.id)?.total ?? 0)) clientOf.set(lead.id, customer);
    }
  }
  return leads
    .map<LeadRevenue>((lead) => {
      const client = clientOf.get(lead.id) ?? null;
      const money = client ? paid.get(client.id) : undefined;
      return {
        leadId: lead.id,
        name: lead.name,
        company: lead.company,
        answer: lead.attribution.heardFrom ?? lead.attribution.source,
        outcome: lead.stage === "won" || lead.stage === "lost" ? lead.stage : "open",
        stage: leadColumn(lead.submission?.columnId).name,
        submittedAt: lead.submittedAt,
        client: client ? { id: client.id, name: client.name } : null,
        period: round(money?.period ?? 0),
        total: round(money?.total ?? 0),
      };
    })
    .sort(
      (a, b) =>
        b.total - a.total || Number(b.client !== null) - Number(a.client !== null) || (b.submittedAt ?? "").localeCompare(a.submittedAt ?? ""),
    );
}
