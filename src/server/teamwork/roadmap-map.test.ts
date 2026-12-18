import { describe, expect, it } from "vitest";
import { descriptionFields, mapRoadmap, type RoadmapTask } from "./roadmap-map";

const BASE = "https://example.teamwork.com";

const PLAIN =
  "Goal type: Primary\nGoal: Lead Generation\nInitiative: Create BOFU page\nNext review: 2026-06-18\nTimeline days: 90\nKPI target: 15\nKPI unit: leads/month\nKPI current: 4\nOwner team: Dev + SEO\nStatus: In Progress\nStrategy document: https://docs.google.com/document/d/abc/edit\nOld task:";

const MARKDOWN =
  "Goal type: Secondary\\\nGoal: Website's Credibility and Authority\\\nKPI target:\\\nKPI unit:\\\nOwner team: SEO + Content Team\\\nStatus: Planned\\\nStrategy document: [https://docs.google.com/document/d/xyz/edit](https://docs.google.com/document/d/xyz/edit)\\\nRelated task: [https://example.teamwork.com/app/tasks/41081619](https://example.teamwork.com/app/tasks/41081619)\n";

function task(overrides: Partial<RoadmapTask>): RoadmapTask {
  return { id: 1, name: "Task", status: "new", progress: 0, tasklistId: 10, parentTaskId: 0, displayOrder: 0, ...overrides };
}

describe("descriptionFields", () => {
  it("reads plain Key: value lines and leaves empty ones out", () => {
    const fields = descriptionFields(PLAIN);
    expect(fields).toMatchObject({
      "goal type": "Primary",
      "kpi target": "15",
      "kpi unit": "leads/month",
      "kpi current": "4",
      "owner team": "Dev + SEO",
      status: "In Progress",
      "strategy document": "https://docs.google.com/document/d/abc/edit",
    });
    expect(fields).not.toHaveProperty("old task");
  });

  it("reads markdown line breaks and links", () => {
    const fields = descriptionFields(MARKDOWN);
    expect(fields["strategy document"]).toBe("https://docs.google.com/document/d/xyz/edit");
    expect(fields["related task"]).toBe("https://example.teamwork.com/app/tasks/41081619");
    expect(fields.status).toBe("Planned");
    expect(fields).not.toHaveProperty("kpi target");
  });

  it("reads an HTML description", () => {
    expect(descriptionFields("<p>KPI target: 0.8</p><p>KPI unit: %</p>Owner team: SEO &amp; Ads<br/>")).toEqual({
      "kpi target": "0.8",
      "kpi unit": "%",
      "owner team": "SEO & Ads",
    });
  });
});

describe("mapRoadmap", () => {
  const lists = [
    { id: 9, name: "General tasks" },
    { id: 10, name: "Lead Generation" },
    { id: 11, name: "Conversion Rate" },
  ];

  it("makes goals from task lists and cards from top-level tasks, subtasks left out", () => {
    const cards = mapRoadmap(
      lists,
      [
        task({ id: 3, name: "CRO Optimization", tasklistId: 11, progress: 10, description: "Goal type: Primary\nStatus: In Progress" }),
        task({ id: 31, name: "A subtask", tasklistId: 11, parentTaskId: 3 }),
        task({ id: 1, name: "Create BOFU page", progress: 30, startDate: "2026-05-18T00:00:00Z", dueDate: "2026-08-18", description: PLAIN, displayOrder: 1 }),
        task({ id: 2, name: "Free SaaS Tool", displayOrder: 2, progress: null }),
      ],
      BASE,
    );
    expect(cards.map((c) => [c.goal, c.name, c.sortOrder, c.workProgress])).toEqual([
      ["Lead Generation", "Create BOFU page", 0, 30],
      ["Lead Generation", "Free SaaS Tool", 1, null],
      ["Conversion Rate", "CRO Optimization", 2, 10],
    ]);
    expect(cards[0]).toMatchObject({
      id: "tw-1",
      priority: "Primary",
      kpiTarget: "15",
      kpiCurrent: "4",
      kpiUnit: "leads/month",
      owner: "Dev + SEO",
      status: "In Progress",
      startDate: "2026-05-18",
      endDate: "2026-08-18",
      nextReview: "2026-06-18",
      duration: "90 days",
      taskUrl: `${BASE}/app/tasks/1`,
    });
  });

  describe("status", () => {
    const stages = [
      { id: 71, name: "Planned" },
      { id: 72, name: "In Progress" },
      { id: 73, name: "Completed" },
    ];
    const inStage = (stageId: number) => [{ workflowId: 7, stageId }];
    const onBoard = (overrides: Partial<RoadmapTask>) => mapRoadmap(lists, [task(overrides)], BASE, stages)[0]!;

    it("is the card's column, not the typed Status line", () => {
      expect(onBoard({ workflowStages: inStage(71), description: "Status: In Progress" }).status).toBe("Planned");
      expect(onBoard({ workflowStages: inStage(72), description: "Status: Planned" }).status).toBe("In Progress");
    });

    it("is Completed, with all work done, in the Completed column or once ticked off", () => {
      expect(onBoard({ workflowStages: inStage(73), progress: 40 })).toMatchObject({ status: "Completed", workProgress: 100 });
      expect(onBoard({ status: "completed", workflowStages: inStage(72) })).toMatchObject({ status: "Completed", workProgress: 100 });
    });

    it("is Backlog for a card in no column", () => {
      expect(onBoard({ workflowStages: inStage(0), description: "Status: In Progress" }).status).toBe("Backlog");
      expect(onBoard({ workflowStages: null }).status).toBe("Backlog");
    });

    it("is the typed Status line while the project has no board", () => {
      expect(mapRoadmap(lists, [task({ description: "Status: Planned" }), task({ id: 2 })], BASE).map((c) => c.status)).toEqual(["Planned", "Not set"]);
    });
  });

  describe("strategy", () => {
    const strategiesOf = (cards: [name: string, description?: string][]) =>
      mapRoadmap(lists, cards.map(([name, description], index) => task({ id: index + 1, name, description, displayOrder: index })), BASE).map((c) => [c.name, c.strategy]);

    it("is the card's Strategy line, written as the strategy's own card is", () => {
      expect(
        strategiesOf([
          ["Content Expansion", "Strategy:Programmatic SEO\nInitiative: Content Expansion"],
          ["Weekly post", "Strategy: monthly blog posts\\\nStatus: Planned"],
          ["Monthly Blog Post"],
        ]),
      ).toEqual([
        ["Content Expansion", "Programmatic SEO"],
        ["Weekly post", "Monthly Blog Post"],
        ["Monthly Blog Post", "Monthly Blog Post"],
      ]);
    });

    it("else the strategy's card that lists it, else itself for a strategy's own card, else null", () => {
      expect(
        strategiesOf([
          ["CRO Optimization", "Goal type: Primary\nInitiative: Landing Pages; Blog layout"],
          ["Blog layout"],
          ["Organic lead gen plan", "Goal type: Primary\nInitiative:"],
          ["Free SaaS Tool", "Goal type: Primary\nInitiative: Free SaaS Tool"],
          ["Something new"],
        ]),
      ).toEqual([
        ["CRO Optimization", "CRO Optimization"],
        ["Blog layout", "CRO Optimization"],
        ["Organic lead gen plan", "Organic lead gen plan"],
        ["Free SaaS Tool", null],
        ["Something new", null],
      ]);
    });

    it("is never a card that is itself an initiative", () => {
      expect(
        strategiesOf([
          ["Free SaaS Tool", "Initiative: Free SaaS Tool"],
          ["Landing Pages", "Initiative: Free SaaS Tool"],
          ["CRO Optimization", "Initiative: Landing Pages"],
        ]),
      ).toEqual([
        ["Free SaaS Tool", null],
        ["Landing Pages", "CRO Optimization"],
        ["CRO Optimization", "CRO Optimization"],
      ]);
    });
  });

  it("gives a card without a Goal type the one its goal's other cards state", () => {
    const cards = mapRoadmap(
      lists,
      [
        task({ id: 1, name: "Blog layout", tasklistId: 11 }),
        task({ id: 2, name: "CRO Optimization", tasklistId: 11, description: "Goal type: Primary" }),
        task({ id: 3, name: "No type anywhere", tasklistId: 10 }),
      ],
      BASE,
    );
    expect(cards.map((c) => [c.name, c.priority])).toEqual([
      ["No type anywhere", "Other"],
      ["Blog layout", "Primary"],
      ["CRO Optimization", "Primary"],
    ]);
  });

  it("falls back to the description's goal when the task list is unknown", () => {
    expect(mapRoadmap([], [task({ tasklistId: 99, description: "Goal: Organic Traffic" })], BASE)[0]!.goal).toBe("Organic Traffic");
  });
});
