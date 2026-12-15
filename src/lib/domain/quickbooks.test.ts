import { describe, expect, it } from "vitest";
import type { Lead } from "@/lib/types";
import { isOrganicLead, matchLead, revenueByLead, summarizeRevenue, type QbData } from "./quickbooks";

const lead = (overrides: Partial<Lead>): Lead =>
  ({ id: "l", name: "Someone", email: null, company: null, attribution: { source: "Organic Search" }, ...overrides }) as Lead;

const DATA: QbData = {
  companyName: "Sandbox Company",
  currency: "USD",
  customers: [
    { id: "1", name: "Amy's Bird Sanctuary", company: "Amy's Bird Sanctuary", contact: null, email: "birds@intuit.com" },
    { id: "2", name: "Bill's Windsurf Shop", company: null, contact: "Bill Lucchini", email: null },
    { id: "3", name: "Cool Cars", company: "Cool Cars Inc", contact: null, email: "cool@cars.com" },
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

describe("summarizeRevenue with matchedOnly", () => {
  it("keeps only clients that match one of the leads, in every figure", () => {
    const summary = summarizeRevenue(DATA, { from: "2026-11-01", to: "2026-11-30" }, "2026-12-07", [LEADS[1]!], { matchedOnly: true });
    expect(summary).toMatchObject({ received: 500.5, previousReceived: 0, payingCustomers: 1, outstanding: 250, overdue: 0, overdueCount: 0 });
    expect(summary.months.at(-2)).toEqual({ month: "2026-10", amount: 0 });
    expect(summary.customers.map((row) => row.name)).toEqual(["Cool Cars"]);
    expect(summary.bySource).toEqual([{ source: "AI Search", amount: 500.5 }]);
  });

  it("leaves everything out when no lead matches", () => {
    const none = summarizeRevenue(DATA, { from: "2026-10-01", to: "2026-10-31" }, "2026-12-07", [], { matchedOnly: true });
    expect(none).toMatchObject({ received: 0, payingCustomers: 0, outstanding: 0, customers: [] });
  });
});

describe("isOrganicLead", () => {
  const withAnswer = (heardFrom: string | null, source = "Unknown") => lead({ attribution: { source, heardFrom } as Lead["attribution"] });

  it("reads the How did you find us? answer, then the source", () => {
    expect(isOrganicLead(withAnswer("Google Search"))).toBe(true);
    expect(isOrganicLead(withAnswer("found you on bing"))).toBe(true);
    expect(isOrganicLead(withAnswer("ChatGPT"))).toBe(true);
    expect(isOrganicLead(withAnswer("Organic (AI)"))).toBe(true);
    expect(isOrganicLead(withAnswer("Google Ads"))).toBe(false);
    expect(isOrganicLead(withAnswer(null, "Organic Search"))).toBe(true);
    expect(isOrganicLead(withAnswer(null, "Referral"))).toBe(false);
  });

  it("leaves out test and spam entries", () => {
    expect(isOrganicLead(lead({ name: "Someone Real", company: "test" }))).toBe(false);
    expect(isOrganicLead(lead({ name: "TEST - please ignore (Home popup)" }))).toBe(false);
    expect(isOrganicLead(lead({ stage: "spam" }))).toBe(false);
    expect(isOrganicLead(lead({ name: "Test Prep Academy" }))).toBe(true);
  });
});

describe("revenueByLead", () => {
  it("gives each lead the client it became and what that client paid, paying leads first", () => {
    const leads = [lead({ id: "x", name: "Nobody Here", submittedAt: "2026-12-01T00:00:00.000Z" }), ...LEADS];
    const rows = revenueByLead(DATA, { from: "2026-11-01", to: "2026-11-30" }, leads);
    expect(rows.map((row) => [row.leadId, row.client?.name ?? null, row.period, row.total])).toEqual([
      ["a", "Amy's Bird Sanctuary", 1000, 1700],
      ["c", "Cool Cars", 500.5, 500.5],
      ["x", null, 0, 0],
    ]);
  });

  it("sorts leads into won, still open and lost by their stage", () => {
    const stages = (["won", "lost", "new", "proposal", "contacted"] as const).map((stage) => lead({ id: stage, name: stage, stage }));
    const rows = revenueByLead(DATA, { from: "2026-11-01", to: "2026-11-30" }, stages);
    expect(Object.fromEntries(rows.map((row) => [row.leadId, row.outcome]))).toEqual({
      won: "won",
      lost: "lost",
      new: "open",
      proposal: "open",
      contacted: "open",
    });
  });
});

describe("matchLead", () => {
  it("matches by email first, then by company name without Inc or LLC", () => {
    expect(matchLead(DATA.customers[0]!, LEADS)?.id).toBe("a");
    expect(matchLead(DATA.customers[2]!, LEADS)?.id).toBe("c");
    expect(matchLead(DATA.customers[1]!, LEADS)).toBeNull();
  });

  it("ignores the price in a card title, and nothing else", () => {
    const card = (name: string) => [lead({ id: "t", name, company: name })];
    expect(matchLead(DATA.customers[2]!, card("Cool Cars - $6k/mo + $15k one time"))?.id).toBe("t");
    expect(matchLead(DATA.customers[2]!, card("Cool Cars - Online Ads"))).toBeNull();
  });

  it("matches the contact person's name, and any of several emails", () => {
    expect(matchLead(DATA.customers[1]!, [lead({ id: "b", name: "Bill Lucchini" })])?.id).toBe("b");
    const shared = { ...DATA.customers[2]!, email: "billing@cars.com, Owner@Example.com" };
    expect(matchLead(shared, [lead({ id: "o", email: "owner@example.com" })])?.id).toBe("o");
  });
});
