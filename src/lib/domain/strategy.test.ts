import { describe, expect, it } from "vitest";
import type { Strategy } from "@/lib/types";
import { goalAchievement, goalProgress, groupByGoal, kpiText, parseKpi, reviewState, summarizeStrategies } from "./strategy";

function strategy(overrides: Partial<Strategy>): Strategy {
  return {
    id: "s",
    sortOrder: 0,
    priority: "Primary",
    goal: "Leads",
    name: "S",
    strategy: null,
    initiatives: [],
    startDate: null,
    endDate: null,
    nextReview: null,
    duration: null,
    kpiTarget: null,
    kpiCurrent: null,
    kpiUnit: null,
    owner: null,
    workProgress: null,
    status: "In Progress",
    taskUrl: null,
    updatedAt: "2026-11-23T00:00:00Z",
    ...overrides,
  };
}

describe("parseKpi", () => {
  it("reads counts, money, percentages, ranges and pluses", () => {
    expect(parseKpi("15 leads/month")).toBe(15);
    expect(parseKpi("$30K/month")).toBe(30_000);
    expect(parseKpi("$1.5M")).toBe(1_500_000);
    expect(parseKpi("0.8%")).toBe(0.8);
    expect(parseKpi("AI traffic 40-50/month")).toBe(40);
    expect(parseKpi("AI traffic 40–50/month")).toBe(40);
    expect(parseKpi("250+ URLs Keyword-Mapped")).toBe(250);
    expect(parseKpi("Traffic 3,000/Month")).toBe(3000);
    expect(parseKpi("0")).toBe(0);
  });
  it("returns null without a number", () => {
    expect(parseKpi("")).toBeNull();
    expect(parseKpi(null)).toBeNull();
    expect(parseKpi("pending")).toBeNull();
  });
});

describe("goalAchievement", () => {
  it("compares current with target", () => {
    expect(goalAchievement("15 leads/month", "4 leads/month")).toBe(27);
    expect(goalAchievement("0.8%", "0.4%")).toBe(50);
    expect(goalAchievement("$30K/month", "$10K/month")).toBe(33);
    expect(goalAchievement("AI traffic 40-50/month", "AI traffic 20/month")).toBe(50);
    expect(goalAchievement("10", "12")).toBe(120);
  });
  it("is null when it cannot be measured", () => {
    expect(goalAchievement("15 leads/month", null)).toBeNull();
    expect(goalAchievement(null, "4")).toBeNull();
    expect(goalAchievement("0", "4")).toBeNull();
  });
});

describe("summarizeStrategies", () => {
  it("averages measurable goals (capped at 100) and reported work", () => {
    const summary = summarizeStrategies([
      strategy({ kpiTarget: "10", kpiCurrent: "5", workProgress: 20 }),
      strategy({ kpiTarget: "10", kpiCurrent: "30", workProgress: 40, status: "Planned" }),
      strategy({ kpiTarget: "10" }),
    ]);
    expect(summary).toEqual({
      total: 3,
      inProgress: 2,
      planned: 1,
      completed: 0,
      averageAchievement: 75,
      measured: 2,
      averageWork: 30,
    });
  });
});

describe("goalProgress", () => {
  const lead = (target: string | null, current: string | null, unit = "leads/month") => strategy({ kpiTarget: target, kpiCurrent: current, kpiUnit: unit });

  it("adds up strategies in the same unit", () => {
    expect(goalProgress([lead("15", "4"), lead("35", "0"), lead("2", "0"), lead("5", "0")])).toEqual({
      current: 4,
      target: 57,
      unit: "leads/month",
      achieved: 7,
      counted: 4,
      currentText: "4",
      targetText: "57",
      otherUnits: [],
    });
  });

  it("shows a single strategy's values as written", () => {
    expect(goalProgress([lead("40-50", "20", "AI traffic/month")])).toMatchObject({ currentText: "20", targetText: "40-50", achieved: 50 });
  });

  it("sums the main unit and names the others", () => {
    const progress = goalProgress([lead("15", "4"), lead("35", "0"), lead("5", null, "qualified leads/month")]);
    expect(progress).toMatchObject({ current: 4, target: 50, achieved: 8, counted: 2, otherUnits: ["qualified leads/month"] });
  });

  it("reads ranges from their lower end and counts a missing current as 0 once one is known", () => {
    expect(goalProgress([lead("40-50", "20", "AI traffic/month"), lead("10", null, "AI traffic/month")])).toMatchObject({
      current: 20,
      target: 50,
      achieved: 40,
    });
  });

  it("has nothing to show without targets or currents", () => {
    expect(goalProgress([lead(null, null)])).toMatchObject({ target: null, achieved: null, counted: 0 });
    expect(goalProgress([lead("5", null)])).toMatchObject({ current: null, target: 5, achieved: null, counted: 1 });
  });
});

describe("groupByGoal", () => {
  it("keeps Teamwork's goal order and counts initiatives", () => {
    const done = { id: "i1", name: "Done", done: true, status: "Completed", startDate: null, dueDate: null, url: null };
    const open = { id: "i2", name: "Open", done: false, status: "Planned", startDate: null, dueDate: null, url: null };
    const groups = groupByGoal([
      strategy({ id: "c", sortOrder: 2, priority: "Secondary", goal: "Traffic" }),
      strategy({ id: "b", sortOrder: 1, goal: "Leads", initiatives: [open] }),
      strategy({ id: "a", sortOrder: 0, goal: "Leads", initiatives: [done, open] }),
    ]);
    expect(groups.map((g) => [g.goal, g.priority])).toEqual([
      ["Leads", "Primary"],
      ["Traffic", "Secondary"],
    ]);
    expect(groups[0]!.strategies.map((s) => s.id)).toEqual(["a", "b"]);
    expect(groups[0]!.initiatives).toEqual({ done: 1, total: 3 });
  });
});

describe("kpiText", () => {
  it("writes the value with its unit", () => {
    expect(kpiText("4", "leads/month")).toBe("4 leads/month");
    expect(kpiText("0.4", "%")).toBe("0.4%");
    expect(kpiText(10000, "$/month")).toBe("$10,000/month");
    expect(kpiText("40-50", "AI traffic/month")).toBe("40-50 AI traffic/month");
    expect(kpiText(null, "leads/month")).toBe("—");
    expect(kpiText("250", null)).toBe("250");
  });
});

describe("reviewState", () => {
  it("flags a past review date", () => {
    expect(reviewState("2026-06-18", "2026-11-23")).toBe("overdue");
    expect(reviewState("2026-12-01", "2026-11-23")).toBe("due");
    expect(reviewState(null, "2026-11-23")).toBeNull();
  });
});
