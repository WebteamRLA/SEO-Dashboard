/**
 * QuickBooks data as the dashboard uses it, and the pure maths on it: revenue
 * counts when money is received (payments and sales receipts, by their date),
 * open invoices are what is still owed. Tested in quickbooks.test.ts.
 */
import { isWithin, previousRange, type DateRange } from "@/lib/date-range";
import type { ISODate, Lead, LeadSource, MonthKey } from "@/lib/types";

export interface QbCustomer {
  id: string;
  name: string;
  company: string | null;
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

/** The lead a customer came from: same email first, then the same company or name. */
export function matchLead(customer: QbCustomer, leads: readonly Lead[]): Lead | null {
  const email = customer.email?.trim().toLowerCase();
  if (email) {
    const byEmail = leads.find((lead) => lead.email?.trim().toLowerCase() === email);
    if (byEmail) return byEmail;
  }
  const names = [customer.company, customer.name].map(normalise).filter(Boolean);
  if (names.length === 0) return null;
  return leads.find((lead) => [lead.company, lead.name].map(normalise).some((name) => name && names.includes(name))) ?? null;
}

const monthOf = (date: ISODate): MonthKey => date.slice(0, 7);

function lastMonths(endMonth: MonthKey, count: number): MonthKey[] {
  const [year, month] = endMonth.split("-").map(Number) as [number, number];
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(Date.UTC(year, month - 1 - (count - 1 - index), 1));
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
  });
}

export function summarizeRevenue(data: QbData, range: DateRange, today: ISODate, leads: readonly Lead[]): RevenueSummary {
  const previous = previousRange(range);
  const inPeriod = data.receipts.filter((receipt) => isWithin(receipt.date, range));
  const received = round(inPeriod.reduce((sum, receipt) => sum + receipt.amount, 0));
  const previousReceived = round(data.receipts.filter((receipt) => isWithin(receipt.date, previous)).reduce((sum, receipt) => sum + receipt.amount, 0));

  const open = data.invoices.filter((invoice) => invoice.balance > 0);
  const late = open.filter((invoice) => invoice.dueDate !== null && invoice.dueDate < today);

  const byMonth = new Map<MonthKey, number>();
  for (const receipt of data.receipts) byMonth.set(monthOf(receipt.date), (byMonth.get(monthOf(receipt.date)) ?? 0) + receipt.amount);
  const endMonth = monthOf(range.to < today ? range.to : today);

  const customerById = new Map(data.customers.map((customer) => [customer.id, customer]));
  const rows = new Map<string, CustomerRevenue>();
  for (const receipt of data.receipts) {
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
