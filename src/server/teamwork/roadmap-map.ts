import { isDoneStatus } from "@/lib/domain/strategy";
import { TEAMWORK_BACKLOG_STAGE, type TeamworkStage } from "@/lib/domain/teamwork-lead-card";
import type { Strategy } from "@/lib/types";

/**
 * Pure mapping from the Teamwork "SEO Roadmap" project to its cards. No
 * network: tested in roadmap-map.test.ts.
 *
 * - A task list is a goal ("Lead Generation").
 * - A top-level task is a card on the board: an initiative ("Create BOFU page"),
 *   or a strategy's own card ("CRO Optimization"). Subtasks are not read.
 * - A card's description holds "Key: value" lines: Strategy (the strategy it is
 *   an initiative of), Goal type, KPI target, KPI unit, KPI current, Owner team,
 *   Next review and Timeline days. Other lines, such as links to outside
 *   documents, are ignored.
 * - A card's status is the column it is in on the board (Backlog when it is in
 *   none), or Completed when the task is completed. The description's "Status:"
 *   line counts only while the project has no columns.
 */

export interface RoadmapTask {
  id: number;
  name: string;
  description?: string | null;
  status?: string | null;
  progress?: number | null;
  startDate?: string | null;
  dueDate?: string | null;
  parentTaskId?: number | null;
  tasklistId?: number | null;
  displayOrder?: number | null;
  updatedAt?: string | null;
  workflowStages?: { workflowId: number; stageId: number }[] | null;
}

export interface RoadmapTasklist {
  id: number;
  name: string;
}

const ENTITIES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&nbsp;": " " };

/** The description as plain lines: HTML breaks become new lines, tags go, and a markdown line break ("\" at the end) is dropped. */
function plainLines(description: string): string[] {
  const text = description
    .replace(/<br\s*\/?>|<\/(p|div|li|h\d)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (entity) => ENTITIES[entity] ?? entity);
  return text.split(/\r?\n/).map((line) => line.replace(/\\\s*$/, "").trim());
}

/** A markdown link "[text](url)" becomes its URL; other values stay as written. */
function unlink(value: string): string {
  const link = /^\[[^\]]*\]\((\S+?)\)$/.exec(value);
  return (link?.[1] ?? value).trim();
}

/** The "Key: value" lines of a strategy's description, keys lower-cased. Empty values are left out. */
export function descriptionFields(description: string | null | undefined): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const line of plainLines(description ?? "")) {
    const match = /^([A-Za-z][A-Za-z ]{0,40}?)\s*:\s*(.*)$/.exec(line);
    if (!match) continue;
    const key = match[1]!.trim().toLowerCase();
    const value = unlink(match[2]!.trim());
    if (value && !(key in fields)) fields[key] = value;
  }
  return fields;
}

const day = (value: string | null | undefined): string | null => (value && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : null);
const taskLink = (baseUrl: string, id: number) => `${baseUrl}/app/tasks/${id}`;
const byOrder = (a: RoadmapTask, b: RoadmapTask) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0) || a.id - b.id;

/** A name as letters and digits only, without a plural ending, so "Monthly Blog Posts" finds "Monthly Blog Post". */
const nameKey = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "").replace(/s$/, "");

/**
 * Finds the strategy a board card is an initiative of: its description's
 * "Strategy:" line, else the strategy's card whose "Initiative:" line lists it,
 * else itself when it is a strategy's own card. Null when Teamwork does not say.
 */
function strategyFinder(cards: readonly RoadmapTask[]): (card: RoadmapTask) => string | null {
  const read = cards.map((card) => ({ name: card.name.trim(), key: nameKey(card.name), fields: descriptionFields(card.description) }));
  const listings = read.flatMap((by) =>
    (by.fields.initiative ?? "")
      .split(";")
      .map(nameKey)
      .filter((key) => key && key !== by.key)
      .map((key) => ({ by, key })),
  );
  // A card another card lists is an initiative, so what its own "Initiative:" line says is not a strategy's list.
  const listed = new Set(listings.map((listing) => listing.key));

  const strategies = new Map<string, string>();
  const listedBy = new Map<string, string>();
  for (const { by, key } of listings) {
    if (listed.has(by.key)) continue;
    strategies.set(by.key, by.name);
    if (!listedBy.has(key)) listedBy.set(key, by.name);
  }
  for (const { name, key, fields } of read) {
    // A strategy's card with its "Initiative:" line left empty.
    if (fields["goal type"] && !fields.initiative && !fields.strategy && !listed.has(key)) strategies.set(key, name);
  }
  // A strategy that has a card of its own is written as that card is.
  const cardName = new Map(read.map(({ key, name }) => [key, name]));
  for (const { fields } of read) {
    const key = nameKey(fields.strategy ?? "");
    if (key && !strategies.has(key)) strategies.set(key, cardName.get(key) ?? fields.strategy!);
  }
  return (card) => {
    const key = nameKey(card.name);
    const typed = nameKey(descriptionFields(card.description).strategy ?? "");
    return strategies.get(typed) ?? listedBy.get(key) ?? strategies.get(key) ?? null;
  };
}

/** The board column a task is in, or null when it is in none (the Backlog). */
function columnOf(task: RoadmapTask, stages: readonly TeamworkStage[]): string | null {
  const ids = new Set((task.workflowStages ?? []).map((entry) => entry.stageId).filter((id) => id !== TEAMWORK_BACKLOG_STAGE));
  return stages.find((stage) => ids.has(stage.id))?.name.trim() || null;
}

function statusOf(task: RoadmapTask, typed: string | undefined, stages: readonly TeamworkStage[]): string {
  if (task.status === "completed") return "Completed";
  if (stages.length > 0) return columnOf(task, stages) ?? "Backlog";
  return typed || "Not set";
}

/**
 * The cards of the roadmap project, goal by goal in task-list order, then in
 * Teamwork's order within each goal. Task lists without tasks (such as "General
 * tasks") have no cards and so no goal.
 */
export function mapRoadmap(
  tasklists: readonly RoadmapTasklist[],
  tasks: readonly RoadmapTask[],
  baseUrl: string,
  /** The roadmap project's board columns; none when it has no board. */
  stages: readonly TeamworkStage[] = [],
): Strategy[] {
  const listOrder = new Map(tasklists.map((list, index) => [list.id, index]));
  const listName = new Map(tasklists.map((list) => [list.id, list.name.trim()]));

  const tops = tasks
    .filter((task) => !task.parentTaskId)
    .sort((a, b) => (listOrder.get(a.tasklistId ?? -1) ?? 999) - (listOrder.get(b.tasklistId ?? -1) ?? 999) || byOrder(a, b));

  // A goal is Primary or Secondary as a whole, so a card that does not say takes what its goal's other cards state.
  const goalTypes = new Map<string, string>();
  const cards = tops.map((task) => {
    const fields = descriptionFields(task.description);
    const goal = listName.get(task.tasklistId ?? -1) || fields.goal || "Other";
    const goalType = (fields["goal type"] ?? "").replace(/\s*goal$/i, "");
    if (goalType && !goalTypes.has(goal)) goalTypes.set(goal, goalType);
    return { task, fields, goal, goalType };
  });

  const strategyOf = strategyFinder(tops);
  return cards.map(({ task, fields, goal, goalType }, index): Strategy => {
    const status = statusOf(task, fields.status, stages);
    const days = fields["timeline days"] ? Number.parseInt(fields["timeline days"], 10) : Number.NaN;
    return {
      id: `tw-${task.id}`,
      sortOrder: index,
      priority: goalType || goalTypes.get(goal) || "Other",
      goal,
      name: task.name.trim(),
      strategy: strategyOf(task),
      startDate: day(task.startDate),
      endDate: day(task.dueDate),
      nextReview: day(fields["next review"]),
      duration: Number.isFinite(days) && days > 0 ? `${days} days` : null,
      kpiTarget: fields["kpi target"] ?? null,
      kpiCurrent: fields["kpi current"] ?? null,
      kpiUnit: fields["kpi unit"] ?? null,
      owner: fields["owner team"] ?? fields.owner ?? null,
      workProgress: isDoneStatus(status) ? 100 : (task.progress ?? null),
      status,
      taskUrl: taskLink(baseUrl, task.id),
      updatedAt: task.updatedAt ?? "",
    };
  });
}
