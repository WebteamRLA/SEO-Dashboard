import { describe, expect, it } from "vitest";
import type { Lead } from "@/lib/types";
import { matchLead, summarizeRevenue, type QbData } from "./quickbooks";

const lead = (overrides: Partial<Lead>): Lead =>
  ({ id: "l", name: "Someone", email: null, company: null, attribution: { source: "Organic Search" }, ...overrides }) as Lead;

const DATA: QbData = {
  companyName: "Sandbox Company",
  currency: "USD",
  customers: [
    { id: "1", name: "Amy's Bird Sanctuary", company: "Amy's Bird Sanctuary", email: "birds@intuit.com" },
    { id: "2", name: "Bill's Windsurf Shop", company: null, email: null },
    { id: "3", name: "Cool Cars", company: "Cool Cars Inc", email: "cool@cars.com" },
  ],
  receipts: [
    { id: "p1", kind: "payment", date: "2026-11-05", amount: 1000, customerId: "1", customerName: "Amy's Bird Sanctuary" },
    { id: "p2", kind: "payment", date: "2026-11-20", amount: 500.5, customerId: "3", customerName: "Cool Cars" },
    { id: "s1", kind: "sales-receipt", date: "2026-10-15", amount: 300, customerId: "2", customerName: "Bill's Windsurf Shop" },
    { id: "p3", kind: "payment", date: "2026-10-02", amount: 700, customerId: "1", customerName: "Amy's Bird Sanctuary" },
  ],
  invoices: [
    { id: "i1", number: "1001", date: "2026-10-01", dueDate: "2026-10-31", total: 900, balance: 400, customerId: "2", customerName: "Bill" },
    { id: "i2", number: "1002", date: "2026-11-25", dueDate: "2026-12-25", total: 250, balance: 250, customerId: "3", customerName: "Cool Cars" },
    { id: "i3", number: "1003", date: "2026-11-01", dueDate: "2026-11-15", total: 1000, balance: 0, customerId: "1", customerName: "Amy" },
  ],
  since: "2024-12-01",
  fetchedAt: "2026-12-07T10:00:00.000Z",
};

const LEADS = [
  lead({ id: "a", email: "BIRDS@intuit.com", attribution: { source: "Referral" } as Lead["attribution"] }),
  lead({ id: "c", name: "Cool Cars", attribution: { source: "AI Search" } as Lead["attribution"] }),
];

describe("summarizeRevenue", () => {
  const summary = summarizeRevenue(DATA, { from: "2026-11-01", to: "2026-11-30" }, "2026-12-07", LEADS);

  it("counts money received in the period against the same-length period before", () => {
    expect(summary).toMatchObject({ received: 1500.5, previousReceived: 1000, payingCustomers: 2 });
  });

  it("totals what is still owed and what is past due", () => {
    expect(summary).toMatchObject({ outstanding: 650, overdue: 400, overdueCount: 1 });
  });

  it("gives 12 months ending with the period's month", () => {
    expect(summary.months).toHaveLength(12);
    expect(summary.months.at(-1)).toEqual({ month: "2026-11", amount: 1500.5 });
    expect(summary.months.at(-2)).toEqual({ month: "2026-10", amount: 1000 });
  });

  it("ranks clients by the period and credits each lead source", () => {
    expect(summary.customers.map((row) => [row.name, row.period, row.total, row.source])).toEqual([
      ["Amy's Bird Sanctuary", 1000, 1700, "Referral"],
      ["Cool Cars", 500.5, 500.5, "AI Search"],
      ["Bill's Windsurf Shop", 0, 300, null],
    ]);
    expect(summary.bySource).toEqual([
      { source: "Referral", amount: 1000 },
      { source: "AI Search", amount: 500.5 },
    ]);
  });
});

describe("matchLead", () => {
  it("matches by email first, then by company name without Inc or LLC", () => {
    expect(matchLead(DATA.customers[0]!, LEADS)?.id).toBe("a");
    expect(matchLead(DATA.customers[2]!, LEADS)?.id).toBe("c");
    expect(matchLead(DATA.customers[1]!, LEADS)).toBeNull();
  });
});
