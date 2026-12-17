import { describe, expect, it } from "vitest";
import type { Strategy, StrategyInitiative } from "@/lib/types";
import { DEFAULT_ROADMAP_COLUMNS, groupInitiatives, initiativeRows, readColumns, readGroupBy, rowsDone } from "./roadmap-view";

function initiative(id: string, status = "Planned"): StrategyInitiative {
  return { id, name: id, done: status === "Completed", status, startDate: null, dueDate: null, url: null };
}

function strategy(overrides: Partial<Strategy>): Strategy {
  return {
    id: "s",
    sortOrder: 0,
    priority: "Primary",
    goal: "Leads",
    name: "S",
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
    updatedAt: "",
    ...overrides,
  };
}

const STRATEGIES = [
  strategy({ id: "traffic", sortOrder: 2, goal: "Traffic", priority: "Secondary", initiatives: [initiative("blog", "In Progress")] }),
  strategy({ id: "funnels", sortOrder: 0, initiatives: [initiative("bofu"), initiative("schema", "Completed")] }),
  strategy({ id: "magnet", sortOrder: 1, initiatives: [] }),
  strategy({ id: "odd", sortOrder: 3, goal: "Brand", priority: "Other", initiatives: [initiative("pr", "Blocked")] }),
];

const ids = (rows: { initiative: StrategyInitiative }[]) => rows.map((row) => row.initiative.id);

describe("initiativeRows", () => {
  it("lists initiatives in strategy order", () => {
    expect(ids(initiativeRows(STRATEGIES))).toEqual(["bofu", "schema", "blog", "pr"]);
  });
});

describe("groupInitiatives", () => {
  it("groups by status in workflow order, only statuses in use, unknown ones last", () => {
    const [section] = groupInitiatives(STRATEGIES, "status");
    expect(section!.groups.map((group) => [group.label, ids(group.rows)])).toEqual([
      ["Planned", ["bofu"]],
      ["In Progress", ["blog"]],
      ["Completed", ["schema"]],
      ["Blocked", ["pr"]],
    ]);
  });

  it("groups by goal under Primary goals and Secondary goals", () => {
    const sections = groupInitiatives(STRATEGIES, "goal");
    expect(sections.map((section) => [section.label, section.groups.map((group) => [group.label, ids(group.rows)])])).toEqual([
      ["Primary goals", [["Leads", ["bofu", "schema"]]]],
      ["Secondary goals", [["Traffic", ["blog"]]]],
      ["Other goals", [["Brand", ["pr"]]]],
    ]);
    expect(sections[0]!.groups[0]!.goal?.strategies).toHaveLength(2);
  });

  it("groups by strategy and keeps strategies without initiatives", () => {
    const [section] = groupInitiatives(STRATEGIES, "strategy");
    expect(section!.groups.map((group) => [group.strategy?.id, ids(group.rows)])).toEqual([
      ["funnels", ["bofu", "schema"]],
      ["magnet", []],
      ["traffic", ["blog"]],
      ["odd", ["pr"]],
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
  it("counts the completed share of a goal’s initiatives, and nothing when it has none", () => {
    const rows = initiativeRows([
      strategy({ id: "a", initiatives: [initiative("1", "Completed"), initiative("2")] }),
      strategy({ id: "b", sortOrder: 1, initiatives: [initiative("3", "Completed"), initiative("4"), initiative("5")] }),
    ]);
    expect(rowsDone(rows)).toBe(40);
    expect(rowsDone([])).toBeNull();
  });
});
