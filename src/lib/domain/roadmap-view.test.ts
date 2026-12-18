import { describe, expect, it } from "vitest";
import type { Strategy, StrategyInitiative } from "@/lib/types";
import { boardRows, DEFAULT_ROADMAP_COLUMNS, groupInitiatives, readColumns, readGroupBy, rowsDone } from "./roadmap-view";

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

describe("groupInitiatives", () => {
  it("under None lists every card of the Teamwork board by its column, in workflow order, unknown columns last", () => {
    const [section] = groupInitiatives(
      [
        strategy({ id: "tw-1", name: "Create BOFU page", sortOrder: 0, status: "In Progress", startDate: "2026-05-18", endDate: "2026-08-18", taskUrl: "https://t/1" }),
        strategy({ id: "tw-2", name: "Content Expansion", sortOrder: 1, status: "Planned", initiatives: [initiative("tagged", "Planned")] }),
        strategy({ id: "tw-3", name: "Blog layout", sortOrder: 2, status: "Completed" }),
        strategy({ id: "tw-4", name: "Link Outreach", sortOrder: 3, status: "On hold" }),
        strategy({ id: "tw-5", name: "New idea", sortOrder: 4, status: "Backlog" }),
        strategy({ id: "tw-6", name: "Free SaaS Tool", sortOrder: 5, status: "In Progress" }),
      ],
      "status",
    );
    expect(section!.groups.map((group) => [group.label, group.rows.map((row) => row.initiative.name)])).toEqual([
      ["Backlog", ["New idea"]],
      ["Planned", ["Content Expansion"]],
      ["In Progress", ["Create BOFU page", "Free SaaS Tool"]],
      ["Completed", ["Blog layout"]],
      ["On hold", ["Link Outreach"]],
    ]);
    expect(section!.groups[2]!.rows[0]!.initiative).toEqual({
      id: "tw-1",
      name: "Create BOFU page",
      done: false,
      status: "In Progress",
      startDate: "2026-05-18",
      dueDate: "2026-08-18",
      url: "https://t/1",
    });
    expect(section!.groups[3]!.rows[0]!.initiative.done).toBe(true);
  });

  it("groups the board's cards by goal under Primary goals and Secondary goals", () => {
    const sections = groupInitiatives(STRATEGIES, "goal");
    expect(sections.map((section) => [section.label, section.groups.map((group) => [group.label, ids(group.rows)])])).toEqual([
      ["Primary goals", [["Leads", ["funnels", "magnet"]]]],
      ["Secondary goals", [["Traffic", ["traffic"]]]],
      ["Other goals", [["Brand", ["odd"]]]],
    ]);
    expect(sections[0]!.groups[0]!.goal?.strategies).toHaveLength(2);
  });

  it("groups the board's cards by the strategy they belong to, those without one last", () => {
    const [section] = groupInitiatives(
      [
        strategy({ id: "loose", sortOrder: 0 }),
        strategy({ id: "bofu", sortOrder: 1, strategy: "Create SEO Funnels" }),
        strategy({ id: "blog", sortOrder: 2, strategy: "CRO Optimization", initiatives: [initiative("tagged")] }),
        strategy({ id: "quiz", sortOrder: 3, strategy: "Create SEO Funnels" }),
      ],
      "strategy",
    );
    expect(section!.groups.map((group) => [group.label, ids(group.rows)])).toEqual([
      ["Create SEO Funnels", ["bofu", "quiz"]],
      ["CRO Optimization", ["blog"]],
      ["No strategy in Teamwork yet", ["loose"]],
    ]);
  });
});

describe("groupInitiatives by strategy, with S-tagged tasks", () => {
  const CARDS = [
    strategy({ id: "aeo", sortOrder: 0, name: "AEO/GEO", strategy: "AEO/GEO" }),
    strategy({ id: "schema", sortOrder: 1, name: "Schema", strategy: "AEO/GEO" }),
    strategy({ id: "cro", sortOrder: 2, name: "CRO Optimization", strategy: "CRO Optimization" }),
    strategy({ id: "layout", sortOrder: 3, name: "Blog layout", strategy: "CRO Optimization" }),
    strategy({ id: "tool", sortOrder: 4, name: "Free SaaS Tool" }),
  ];
  const TAGGED = [
    { strategy: "AEO/GEO", initiatives: [initiative("chatgpt"), initiative("site-schema")] },
    { strategy: "Backlink", initiatives: [initiative("outreach")] },
  ];

  it("lists a strategy's tagged tasks when it has any, and its board cards when it has none", () => {
    const [section] = groupInitiatives(CARDS, "strategy", TAGGED);
    expect(section!.groups.map((group) => [group.label, ids(group.rows)])).toEqual([
      ["AEO/GEO", ["chatgpt", "site-schema"]],
      ["CRO Optimization", ["layout"]],
      ["No strategy in Teamwork yet", ["tool"]],
    ]);
    // A tagged task takes its goal and owner from the strategy's card.
    expect(section!.groups[0]!.rows.map((row) => row.strategy.id)).toEqual(["aeo", "aeo"]);
  });

  it("under None lists the board's cards and the tagged tasks, each once, without tasks whose strategy has no card", () => {
    const twice = [...TAGGED, { strategy: "CRO Optimization", initiatives: [initiative("chatgpt"), initiative("tool")] }];
    const [section] = groupInitiatives(CARDS, "status", twice);
    expect(section!.groups.map((group) => [group.label, ids(group.rows)])).toEqual([
      ["Planned", ["chatgpt", "site-schema"]],
      ["In Progress", ["schema", "layout", "tool"]],
    ]);
  });

  it("under Goal lists only the board's cards", () => {
    const all = groupInitiatives(CARDS, "goal", TAGGED).flatMap((section) => section.groups.flatMap((group) => ids(group.rows)));
    expect(all).toEqual(["schema", "layout", "tool"]);
  });

  it("keeps a strategy's own card when the list has nothing else of that strategy", () => {
    const alone = [strategy({ id: "plan", name: "Organic lead gen plan", strategy: "Organic lead gen plan" })];
    const tasks = [{ strategy: "Organic lead gen plan", initiatives: [initiative("analysis")] }];
    const listed = (groupBy: "status" | "goal" | "strategy", tagged = tasks) =>
      groupInitiatives(alone, groupBy, tagged).flatMap((section) => section.groups.flatMap((group) => ids(group.rows)));
    expect(listed("status", [])).toEqual(["plan"]);
    expect(listed("strategy", [])).toEqual(["plan"]);
    expect(listed("goal")).toEqual(["plan"]);
    expect(listed("status")).toEqual(["analysis"]);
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
    const rows = boardRows(["Completed", "Planned", "Completed", "In Progress", "Backlog"].map((status, index) => strategy({ id: String(index), status })));
    expect(rowsDone(rows)).toBe(40);
    expect(rowsDone([])).toBeNull();
  });
});
