import { describe, expect, it } from "vitest";
import type { Strategy } from "@/lib/types";
import { DEFAULT_ROADMAP_COLUMNS, groupInitiatives, initiativeRows, readColumns, readGroupBy, rowsDone, type RoadmapGroupBy } from "./roadmap-view";

function card(overrides: Partial<Strategy>): Strategy {
  return {
    id: "s",
    sortOrder: 0,
    priority: "Primary",
    goal: "Leads",
    name: "S",
    strategy: null,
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
    updatedAt: "",
    ...overrides,
  };
}

const CARDS = [
  card({ id: "blog", sortOrder: 5, name: "Monthly Blog Post", strategy: "Monthly Blog Post", goal: "Content", priority: "Secondary" }),
  card({ id: "bofu", sortOrder: 0, name: "Create BOFU page" }),
  card({ id: "cro", sortOrder: 1, name: "CRO Optimization", strategy: "CRO Optimization", goal: "Conversion" }),
  card({ id: "layout", sortOrder: 2, name: "Blog layout", strategy: "CRO Optimization", goal: "Conversion", status: "Completed" }),
  card({ id: "ctas", sortOrder: 3, name: "CTAs improvement", strategy: "CRO Optimization", goal: "Conversion", status: "Planned" }),
  card({ id: "pr", sortOrder: 4, name: "PR", strategy: "Brand", goal: "Brand", priority: "Other", status: "On hold" }),
];

const ids = (rows: { initiative: { id: string } }[]) => rows.map((row) => row.initiative.id);
const grouped = (cards: Strategy[], groupBy: RoadmapGroupBy) =>
  groupInitiatives(cards, groupBy).map((section) => [section.label, section.groups.map((group) => [group.label, ids(group.rows)])]);

describe("initiativeRows", () => {
  it("lists the board's cards in order, without a strategy's own card unless it is all the strategy has", () => {
    expect(ids(initiativeRows(CARDS))).toEqual(["bofu", "layout", "ctas", "pr", "blog"]);
  });

  it("reads a row from its card", () => {
    const [row] = initiativeRows([
      card({ id: "tw-1", name: "Create BOFU page", strategy: "Create SEO Funnels", status: "Completed", startDate: "2026-05-18", endDate: "2026-08-18", taskUrl: "https://t/1" }),
    ]);
    expect(row!.strategyName).toBe("Create SEO Funnels");
    expect(row!.initiative).toEqual({
      id: "tw-1",
      name: "Create BOFU page",
      done: true,
      status: "Completed",
      startDate: "2026-05-18",
      dueDate: "2026-08-18",
      url: "https://t/1",
    });
  });
});

describe("groupInitiatives", () => {
  it("groups by board column in workflow order, only columns in use, unknown ones last", () => {
    expect(grouped([...CARDS, card({ id: "idea", sortOrder: 9, status: "Backlog" })], "status")).toEqual([
      [
        null,
        [
          ["Backlog", ["idea"]],
          ["Planned", ["ctas"]],
          ["In Progress", ["bofu", "blog"]],
          ["Completed", ["layout"]],
          ["On hold", ["pr"]],
        ],
      ],
    ]);
  });

  it("groups by goal under Primary goals and Secondary goals", () => {
    expect(grouped(CARDS, "goal")).toEqual([
      [
        "Primary goals",
        [
          ["Leads", ["bofu"]],
          ["Conversion", ["layout", "ctas"]],
        ],
      ],
      ["Secondary goals", [["Content", ["blog"]]]],
      ["Other goals", [["Brand", ["pr"]]]],
    ]);
  });

  it("groups by strategy, the initiatives without one last", () => {
    expect(grouped(CARDS, "strategy")).toEqual([
      [
        null,
        [
          ["CRO Optimization", ["layout", "ctas"]],
          ["Brand", ["pr"]],
          ["Monthly Blog Post", ["blog"]],
          ["No strategy in Teamwork yet", ["bofu"]],
        ],
      ],
    ]);
  });
});

describe("saved view choices", () => {
  it("keeps known columns in display order and falls back to the defaults", () => {
    expect(readColumns(["due", "nope", "status", "strategy"])).toEqual(["strategy", "due"]);
    expect(readColumns(null)).toEqual([...DEFAULT_ROADMAP_COLUMNS]);
    expect(readColumns([])).toEqual([]);
  });

  it("falls back to grouping by status", () => {
    expect(readGroupBy("goal")).toBe("goal");
    expect(readGroupBy("owner")).toBe("status");
    expect(readGroupBy("none")).toBe("status");
    expect(readGroupBy("status")).toBe("status");
  });
});

describe("rowsDone", () => {
  it("counts the completed share of a group's cards, and nothing when it has none", () => {
    const rows = initiativeRows(["Completed", "Planned", "Completed", "In Progress", "Backlog"].map((status, index) => card({ id: String(index), status })));
    expect(rowsDone(rows)).toBe(40);
    expect(rowsDone([])).toBeNull();
  });
});
