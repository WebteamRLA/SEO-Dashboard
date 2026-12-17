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
    expect(magnet).toMatchObject({ priority: "Other", status: "Not set", initiatives: [], workProgress: null });
    expect(cro!.workProgress).toBe(50);
    expect(cro!.initiatives.map((i) => [i.name, i.done, i.status])).toEqual([
      ["CTAs improvement", false, "In Progress"],
      ["Landing Pages Improvements", true, "Completed"],
    ]);
  });

  it("reads an initiative's status from Teamwork: completed, typed, progress, its strategy's, or not started", () => {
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
    expect(strategy!.initiatives.map((i) => i.status)).toEqual(["Pending", "In Progress", "Not started", "Completed"]);
    expect(other!.initiatives.map((i) => i.status)).toEqual(["Planned"]);
  });

  it("shows a completed strategy as Completed and fully done", () => {
    const [strategy] = mapRoadmap(lists, [task({ status: "completed", progress: 40, description: "Status: In Progress" })], BASE, [], {});
    expect(strategy).toMatchObject({ status: "Completed", workProgress: 100 });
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
