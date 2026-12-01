import { describe, expect, it } from "vitest";
import type { MonthlyReportData } from "@/lib/data/reports";
import { reportWording, summaryText } from "./report-document";

const missing = { status: "not-connected", message: "Not set up." } as const;

function report(overrides: Partial<MonthlyReportData>): MonthlyReportData {
  return {
    month: "2026-10",
    range: { from: "2026-10-01", to: "2026-10-31" },
    previousRange: { from: "2026-09-01", to: "2026-09-30" },
    generatedAt: "2026-11-02T09:00:00.000Z",
    search: missing,
    traffic: missing,
    conversions: missing,
    leads: missing,
    work: missing,
    strategy: missing,
    ...overrides,
  };
}

describe("summaryText", () => {
  it("tells the month's story from the figures", () => {
    const text = summaryText(
      report({
        traffic: {
          status: "ok",
          data: {
            totals: {
              current: { sessions: 2431, users: 1900, organicSessions: 885, organicUsers: 700 },
              previous: { sessions: 3750, users: 2900, organicSessions: 1046, organicUsers: 800 },
            },
            channels: [],
          },
        },
        leads: {
          status: "ok",
          data: {
            current: { total: 4, organic: 2, genuine: 3, spam: 1, won: 1, wonRevenue: 18000 },
            previous: { total: 0, organic: 0, genuine: 0, spam: 0, won: 0, wonRevenue: 0 },
            bySource: [],
          },
        },
        work: { status: "ok", data: { completed: 1, previousCompleted: 0, open: 2, completedTasks: [] } },
      }),
    );
    expect(text).toBe(
      "Organic search brought 885 visits to the site in October 2026, down 15% on the month before. " +
        "There were 3 genuine leads, 2 of them from organic search, and 1 deal worth $18,000 was won. " +
        "1 SEO task was completed, with 2 still open.",
    );
  });

  it("says so when nothing could be loaded", () => {
    expect(summaryText(report({}))).toBe("No figures could be loaded for October 2026.");
  });
});

describe("reportWording", () => {
  it("names a whole month after the month, and any other period after its dates", () => {
    expect(reportWording(report({}))).toMatchObject({ title: "October 2026", versus: "September", before: "the month before" });
    expect(
      reportWording(report({ periodLabel: "Last 30 days", range: { from: "2026-11-01", to: "2026-11-30" } })),
    ).toMatchObject({ eyebrow: "SEO report · Last 30 days", versus: "before", compared: "the previous 30 days", during: "over Nov 1 – 30, 2026" });
  });
});
