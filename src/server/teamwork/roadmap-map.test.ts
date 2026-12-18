import { describe, expect, it } from "vitest";
import { descriptionFields, mapRoadmap, mapTaggedInitiatives, type RoadmapTask } from "./roadmap-map";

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
  const tags = {
    "1": { id: 1, name: "S Create SEO Funnels" },
    "2": { id: 2, name: "S CRO Optimization" },
    "3": { id: 3, name: "SEOTeam" },
    "4": { id: 4, name: "CRO Optimization" },
    "5": { id: 5, name: "S AEO GEO" },
  };
  const lists = [
    { id: 9, name: "General tasks" },
    { id: 10, name: "Lead Generation" },
    { id: 11, name: "Conversion Rate" },
  ];

  it("makes goals from task lists, strategies from tasks and initiatives from tagged tasks", () => {
    const strategies = mapRoadmap(
      lists,
      [
        task({ id: 3, name: "CRO Optimization", tasklistId: 11, progress: 10, description: "Goal type: Primary\nStatus: In Progress\nKPI target: 0.8\nKPI unit: %\nKPI current: 0.4" }),
        task({ id: 31, name: "CTAs improvement", tasklistId: 11, parentTaskId: 3, tagIds: [2], description: "Status: In Progress" }),
        task({ id: 30, name: "Landing Pages Improvements", tasklistId: 11, parentTaskId: 3, tagIds: [2], status: "completed" }),
        task({ id: 1, name: "Create SEO Funnels", progress: 30, startDate: "2026-05-18", dueDate: "2026-08-18", description: PLAIN, displayOrder: 1 }),
        task({ id: 2, name: "Lead Magnet Tool", displayOrder: 2, description: "KPI target: 35\nKPI unit: leads/month\nKPI current: 0" }),
        task({ id: 11, name: "Create BOFU page", parentTaskId: 1, startDate: "2026-05-18T00:00:00Z", dueDate: "2026-08-18", tagIds: [1] }),
        task({ id: 12, name: "Subtask without a tag", parentTaskId: 1 }),
      ],
      BASE,
      [],
      tags,
    );

    expect(strategies.map((s) => [s.goal, s.name, s.sortOrder])).toEqual([
      ["Lead Generation", "Create SEO Funnels", 0],
      ["Lead Generation", "Lead Magnet Tool", 1],
      ["Conversion Rate", "CRO Optimization", 2],
    ]);
    const [funnels, magnet, cro] = strategies;
    expect(funnels).toMatchObject({
      id: "tw-1",
      priority: "Primary",
      kpiTarget: "15",
      kpiCurrent: "4",
      kpiUnit: "leads/month",
      owner: "Dev + SEO",
      workProgress: 0,
      status: "In Progress",
      startDate: "2026-05-18",
      endDate: "2026-08-18",
      nextReview: "2026-06-18",
      duration: "90 days",
      taskUrl: `${BASE}/app/tasks/1`,
    });
    expect(funnels!.initiatives).toEqual([
      {
        id: "tw-11",
        name: "Create BOFU page",
        done: false,
        status: "In Progress",
        startDate: "2026-05-18",
        dueDate: "2026-08-18",
        url: `${BASE}/app/tasks/11`,
      },
    ]);
    // Task done counts initiatives, not the percentage typed on the Teamwork task.
    expect(magnet).toMatchObject({ priority: "Primary", status: "Not set", initiatives: [], workProgress: null });
    expect(cro!.workProgress).toBe(50);
    expect(cro!.initiatives.map((i) => [i.name, i.done, i.status])).toEqual([
      ["CTAs improvement", false, "In Progress"],
      ["Landing Pages Improvements", true, "Completed"],
    ]);
  });

  it("reads an initiative's status from Teamwork: completed, typed, progress, its strategy's, or Planned", () => {
    const [strategy, other] = mapRoadmap(
      lists,
      [task({ id: 1, name: "Create SEO Funnels", tasklistId: 10 }), task({ id: 6, name: "CRO Optimization", tasklistId: 11, description: "Status: Planned" })],
      BASE,
      [
        task({ id: 2, tagIds: [1], status: "completed", description: "Status: In Review" }),
        task({ id: 3, tagIds: [1], description: "Status: Pending", progress: 40 }),
        task({ id: 4, tagIds: [1], progress: 40 }),
        task({ id: 5, tagIds: [1] }),
        task({ id: 7, tagIds: [2] }),
      ],
      tags,
    );
    expect(strategy!.initiatives.map((i) => i.status)).toEqual(["Pending", "In Progress", "Planned", "Completed"]);
    expect(other!.initiatives.map((i) => i.status)).toEqual(["Planned"]);
  });

  describe("with board columns in Teamwork", () => {
    const stages = [
      { id: 71, name: "Planned" },
      { id: 72, name: "In Progress" },
      { id: 73, name: "Completed" },
    ];
    const inStage = (stageId: number) => [{ workflowId: 7, stageId }];
    const roadmap = (strategy: Partial<RoadmapTask>, seoTasks: RoadmapTask[] = [task({ id: 2, tagIds: [1] })]) =>
      mapRoadmap(lists, [task({ id: 1, name: "Create SEO Funnels", ...strategy })], BASE, seoTasks, tags, stages)[0]!;

    it("takes a strategy's status from its column, not the typed Status line, and its initiatives follow", () => {
      const planned = roadmap({ workflowStages: inStage(71), description: "Status: In Progress" });
      expect([planned.status, planned.initiatives[0]!.status]).toEqual(["Planned", "Planned"]);
      const active = roadmap({ workflowStages: inStage(72), description: "Status: Planned" });
      expect([active.status, active.initiatives[0]!.status]).toEqual(["In Progress", "In Progress"]);
    });

    it("shows a strategy moved to the Completed column, and its initiatives, as completed", () => {
      const strategy = roadmap({ workflowStages: inStage(73), description: "Status: In Progress" }, [
        task({ id: 2, tagIds: [1] }),
        task({ id: 3, tagIds: [1], progress: 40 }),
      ]);
      expect(strategy).toMatchObject({ status: "Completed", workProgress: 100 });
      expect(strategy.initiatives.map((i) => [i.status, i.done])).toEqual([
        ["Completed", true],
        ["Completed", true],
      ]);
    });

    it("shows a card in no column as Backlog", () => {
      expect(roadmap({ workflowStages: inStage(0), description: "Status: In Progress" }).status).toBe("Backlog");
      expect(roadmap({ workflowStages: null }).status).toBe("Backlog");
    });

    it("keeps a ticked-off task Completed whatever its column", () => {
      expect(roadmap({ status: "completed", workflowStages: inStage(72) }).status).toBe("Completed");
    });

    it("gives a roadmap subtask in a column of its own that column's status", () => {
      const [strategy] = mapRoadmap(
        lists,
        [
          task({ id: 1, name: "Create SEO Funnels", workflowStages: inStage(72) }),
          task({ id: 11, parentTaskId: 1, tagIds: [1], workflowStages: inStage(71) }),
        ],
        BASE,
        [],
        tags,
        stages,
      );
      expect(strategy!.initiatives[0]!.status).toBe("Planned");
    });

    it("leaves the columns of the SEO project's own board out of it", () => {
      const strategy = roadmap({ workflowStages: inStage(71) }, [task({ id: 2, tagIds: [1], workflowStages: [{ workflowId: 8, stageId: 99 }] })]);
      expect(strategy.initiatives[0]!.status).toBe("Planned");
    });
  });

  it("shows a completed strategy as Completed and fully done", () => {
    const [strategy] = mapRoadmap(lists, [task({ status: "completed", progress: 40, description: "Status: In Progress" })], BASE, [], {});
    expect(strategy).toMatchObject({ status: "Completed", workProgress: 100 });
  });

  it("gives a card without a Goal type the one its goal's other cards state", () => {
    const strategies = mapRoadmap(
      lists,
      [
        task({ id: 1, name: "Blog layout", tasklistId: 11 }),
        task({ id: 2, name: "CRO Optimization", tasklistId: 11, description: "Goal type: Primary" }),
        task({ id: 3, name: "No type anywhere", tasklistId: 10 }),
      ],
      BASE,
      [],
      {},
    );
    expect(strategies.map((s) => [s.name, s.priority])).toEqual([
      ["No type anywhere", "Other"],
      ["Blog layout", "Primary"],
      ["CRO Optimization", "Primary"],
    ]);
  });

  it("finds the strategy a card belongs to: its S tag, the card that lists it, or itself", () => {
    const strategies = mapRoadmap(
      lists,
      [
        task({ id: 1, name: "Create BOFU page", tagIds: [1], displayOrder: 1, description: "Initiative: Create BOFU page" }),
        task({ id: 2, name: "AEO/GEO", displayOrder: 2 }),
        task({ id: 3, name: "Schema", tagIds: [5], displayOrder: 3 }),
        task({ id: 4, name: "Revenue Tracking", displayOrder: 4, description: "Initiative: Team Meeting; Blog layout" }),
        task({ id: 5, name: "Blog layout", displayOrder: 5 }),
        task({ id: 6, name: "Free SaaS Tool", displayOrder: 6, description: "Initiative: Free SaaS Tool" }),
      ],
      BASE,
      [],
      tags,
    );
    expect(strategies.map((s) => [s.name, s.strategy])).toEqual([
      ["Create BOFU page", "Create SEO Funnels"],
      ["AEO/GEO", "AEO/GEO"],
      ["Schema", "AEO/GEO"],
      ["Revenue Tracking", "Revenue Tracking"],
      ["Blog layout", "Revenue Tracking"],
      ["Free SaaS Tool", null],
    ]);
  });

  it("collects everything tagged S by strategy, strategies without a card of their own included", () => {
    const cards = [
      task({ id: 1, name: "Create BOFU page", tagIds: [1], status: "new" }),
      task({ id: 2, name: "AEO/GEO", tasklistId: 11, description: "Status: In Progress" }),
      task({ id: 3, name: "Blog layout", tasklistId: 11 }),
    ];
    const seo = [
      task({ id: 60, name: "Schema audit", tagIds: [5] }),
      task({ id: 61, name: "Form test", tagIds: [1], status: "completed" }),
      task({ id: 62, name: "CTA test", tagIds: [2] }),
      task({ id: 63, name: "Team tag", tagIds: [3] }),
    ];
    const strategies = mapRoadmap(lists, cards, BASE, seo, tags);
    const tagged = mapTaggedInitiatives(strategies, cards, BASE, seo, tags);
    expect(tagged.map((entry) => [entry.strategy, entry.initiatives.map((i) => [i.name, i.status])])).toEqual([
      ["Create SEO Funnels", [["Create BOFU page", "Planned"], ["Form test", "Completed"]]],
      ["CRO Optimization", [["CTA test", "Planned"]]],
      ["AEO/GEO", [["Schema audit", "In Progress"]]],
    ]);
  });

  it("reads a card's strategy from its Strategy line, after its S tag and before anything guessed", () => {
    const cards = [
      task({ id: 1, name: "Content Expansion", displayOrder: 1, description: "Strategy:Programmatic SEO\nInitiative: Content Expansion" }),
      task({ id: 2, name: "Link Outreach", displayOrder: 2, description: "Strategy: create seo funnel\\\nStatus: Planned" }),
      task({ id: 3, name: "Schema", displayOrder: 3, tagIds: [5], description: "Strategy: Programmatic SEO" }),
      task({ id: 4, name: "Revenue Tracking", displayOrder: 4, description: "Initiative: Blog layout" }),
      task({ id: 5, name: "Blog layout", displayOrder: 5, description: "Strategy: Programmatic SEO" }),
    ];
    const seo = [task({ id: 61, name: "Form test", tagIds: [1] })];
    const strategies = mapRoadmap(lists, cards, BASE, seo, tags);
    expect(strategies.map((s) => [s.name, s.strategy])).toEqual([
      ["Content Expansion", "Programmatic SEO"],
      ["Link Outreach", "Create SEO Funnels"],
      ["Schema", "AEO GEO"],
      ["Revenue Tracking", "Revenue Tracking"],
      ["Blog layout", "Programmatic SEO"],
    ]);
    // Tasks tagged with that strategy take the card's status.
    expect(mapTaggedInitiatives(strategies, cards, BASE, seo, tags)[0]).toMatchObject({
      strategy: "Create SEO Funnels",
      initiatives: [{ name: "Form test", status: "Planned" }],
    });
  });

  it("does not take a card that is itself an initiative for a strategy", () => {
    const strategies = mapRoadmap(
      lists,
      [
        task({ id: 1, name: "Free SaaS Tool", displayOrder: 1, description: "Initiative: Free SaaS Tool" }),
        task({ id: 2, name: "Landing Pages", displayOrder: 2, description: "Initiative: Free SaaS Tool" }),
        task({ id: 3, name: "CRO Optimization", displayOrder: 3, description: "Initiative: Landing Pages" }),
      ],
      BASE,
      [],
      {},
    );
    expect(strategies.map((s) => [s.name, s.strategy])).toEqual([
      ["Free SaaS Tool", null],
      ["Landing Pages", "CRO Optimization"],
      ["CRO Optimization", "CRO Optimization"],
    ]);
  });

  it("gives a tagged task the status of a card with the same tag when the strategy has no card of its own", () => {
    const cards = [task({ id: 1, name: "Create BOFU page", tagIds: [1], description: "Status: In Progress" })];
    const seo = [task({ id: 61, name: "Form test", tagIds: [1] })];
    const [funnels] = mapTaggedInitiatives(mapRoadmap(lists, cards, BASE, seo, tags), cards, BASE, seo, tags);
    expect(funnels!.initiatives.map((i) => [i.name, i.status])).toEqual([
      ["Create BOFU page", "In Progress"],
      ["Form test", "In Progress"],
    ]);
  });

  it("falls back to the description's goal when the task list is unknown", () => {
    const [strategy] = mapRoadmap([], [task({ tasklistId: 99, description: "Goal: Organic Traffic" })], BASE, [], {});
    expect(strategy!.goal).toBe("Organic Traffic");
  });

  it("lists a strategy's tasks with the open ones first, by due date", () => {
    const [funnels] = mapRoadmap(
      lists,
      [task({ id: 1, name: "Create SEO Funnels" })],
      BASE,
      [
        task({ id: 50, name: "Published", status: "completed", dueDate: "2026-12-14", tagIds: [1] }),
        task({ id: 51, name: "Undated", tagIds: [1] }),
        task({ id: 52, name: "Later", dueDate: "2026-12-31T00:00:00Z", tagIds: [3, 1] }),
        task({ id: 53, name: "Next", dueDate: "2026-12-17", tagIds: [1] }),
      ],
      tags,
    );
    expect(funnels!.initiatives.map((i) => i.name)).toEqual(["Next", "Later", "Undated", "Published"]);
  });

  it("matches a tag to a strategy when only one of them is plural", () => {
    const [blog] = mapRoadmap(lists, [task({ id: 1, name: "Monthly Blog Post" })], BASE, [task({ id: 70, name: "A post", tagIds: [9] })], {
      "9": { id: 9, name: "S Monthly Blog Posts" },
    });
    expect(blog!.initiatives.map((i) => i.name)).toEqual(["A post"]);
    expect(blog!.strategy).toBe("Monthly Blog Post");
  });

  it("matches a tag to a strategy whatever its punctuation and case, and only with the S prefix", () => {
    const strategies = mapRoadmap(
      lists,
      [task({ id: 1, name: "AEO/GEO" }), task({ id: 2, name: "CRO optimization", tasklistId: 11 })],
      BASE,
      [
        task({ id: 60, name: "Schema audit", tagIds: [5] }),
        task({ id: 61, name: "Form test", tagIds: [2] }),
        task({ id: 62, name: "No prefix", tagIds: [4] }),
        task({ id: 63, name: "Team tag", tagIds: [3] }),
        task({ id: 64, name: "No tags", tagIds: null }),
      ],
      tags,
    );
    expect(strategies.map((s) => [s.name, s.initiatives.map((i) => i.name)])).toEqual([
      ["AEO/GEO", ["Schema audit"]],
      ["CRO optimization", ["Form test"]],
    ]);
  });
});
