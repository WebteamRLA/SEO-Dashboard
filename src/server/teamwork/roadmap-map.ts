import { DEFAULT_INITIATIVE_STATUS, isDoneStatus } from "@/lib/domain/strategy";
import { TEAMWORK_BACKLOG_STAGE, type TeamworkStage } from "@/lib/domain/teamwork-lead-card";
import type { Strategy, StrategyInitiative, TaggedInitiatives } from "@/lib/types";

/**
 * Pure mapping from the Teamwork "SEO Roadmap" project to strategies. No
 * network: tested in roadmap-map.test.ts.
 *
 * - A task list is a goal ("Lead Generation").
 * - A top-level task is a strategy ("Create SEO Funnels").
 * - A task tagged "S <strategy>" ("S Monthly Blog Posts") is an initiative of
 *   that strategy, whether it is in the SEO project or a subtask in this one.
 *   Subtasks without such a tag are not shown.
 * - The strategy's description holds "Key: value" lines: Goal type, KPI target,
 *   KPI unit, KPI current, Owner team, Next review, Timeline days, and Strategy:
 *   the strategy the card is an initiative of.
 *   Other lines, such as links to outside documents, are ignored.
 * - A strategy's status is the column its card is in on the project's board
 *   (Backlog when it is in none), or Completed when the task is completed. The
 *   description's "Status:" line counts only while the project has no columns.
 * - An initiative's status is Completed when the task is completed, else its
 *   own column on the same board, else its description's "Status:" line
 *   (Pending, In Review…), else Completed when its strategy is, else In
 *   Progress when its progress is above 0, else its strategy's status, else
 *   Planned. Columns of the SEO project's own board are not statuses.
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
  tagIds?: number[] | null;
  workflowStages?: { workflowId: number; stageId: number }[] | null;
}

export type TeamworkTags = Record<string, { id: number; name?: string }>;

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

/**
 * A name as letters and digits only, without a plural ending, so the tag "S AEO GEO"
 * finds the strategy "AEO/GEO" and "S Monthly Blog Posts" finds "Monthly Blog Post".
 */
const nameKey = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "").replace(/s$/, "");

/** Open tasks first, then by due date, undated last. */
const byDue = (a: RoadmapTask, b: RoadmapTask) =>
  Number(a.status === "completed") - Number(b.status === "completed") ||
  (day(a.dueDate) ?? "9999").localeCompare(day(b.dueDate) ?? "9999") ||
  a.id - b.id;

/** The strategy each "S <strategy>" tag names, by tag id. */
function strategyTags(tags: TeamworkTags): Map<number, string> {
  const names = new Map<number, string>();
  for (const tag of Object.values(tags)) {
    const name = /^S\s+(.+)$/.exec(tag.name?.trim() ?? "")?.[1];
    if (name) names.set(tag.id, name);
  }
  return names;
}

/**
 * Finds the strategy a board card is an initiative of: the one its "S <strategy>"
 * tag names, else its description's "Strategy:" line, else the card whose
 * "Initiative:" line lists it, else itself when it is a strategy's own card.
 * Null when Teamwork does not say.
 */
function strategyFinder(cards: readonly RoadmapTask[], tags: TeamworkTags): (card: RoadmapTask) => string | null {
  const tagNames = strategyTags(tags);
  const cardName = new Map(cards.map((card) => [nameKey(card.name), card.name.trim()]));
  // A strategy that has a card of its own is written as that card is ("AEO/GEO", not the tag's "AEO GEO").
  const strategies = new Map([...tagNames.values()].map((name) => [nameKey(name), cardName.get(nameKey(name)) ?? name]));
  const listings: { by: RoadmapTask; key: string }[] = [];
  for (const card of cards) {
    const fields = descriptionFields(card.description);
    const typedKey = nameKey(fields.strategy ?? "");
    if (typedKey && !strategies.has(typedKey)) strategies.set(typedKey, cardName.get(typedKey) ?? fields.strategy!);
    for (const key of (fields.initiative ?? "").split(";").map(nameKey)) {
      if (key && key !== nameKey(card.name)) listings.push({ by: card, key });
    }
  }
  // A card another card lists is an initiative, so what its own "Initiative:" line says is not a strategy's list.
  const listed = new Set(listings.map((listing) => listing.key));
  const listedBy = new Map<string, string>();
  for (const { by, key } of listings) {
    if (listed.has(nameKey(by.name))) continue;
    strategies.set(nameKey(by.name), by.name.trim());
    if (!listedBy.has(key)) listedBy.set(key, by.name.trim());
  }
  return (card) => {
    const stated = (card.tagIds ?? []).flatMap((id) => tagNames.get(id) ?? [])[0] ?? descriptionFields(card.description).strategy;
    const key = nameKey(card.name);
    return (stated ? strategies.get(nameKey(stated)) : undefined) ?? listedBy.get(key) ?? strategies.get(key) ?? null;
  };
}

/** The tasks carrying an "S <strategy>" tag, by the strategy name's key. */
function tasksByStrategy(tasks: readonly RoadmapTask[], tags: TeamworkTags): Map<string, RoadmapTask[]> {
  const strategyOfTag = strategyTags(tags);
  const found = new Map<string, RoadmapTask[]>();
  for (const task of [...tasks].sort(byDue)) {
    for (const key of new Set((task.tagIds ?? []).flatMap((id) => (strategyOfTag.has(id) ? [nameKey(strategyOfTag.get(id)!)] : [])))) {
      found.set(key, [...(found.get(key) ?? []), task]);
    }
  }
  return found;
}

/** The board column a task is in, or null when it is in none of `stages` (the Backlog, or another project's board). */
function columnOf(task: RoadmapTask, stages: readonly TeamworkStage[]): string | null {
  const ids = new Set((task.workflowStages ?? []).map((entry) => entry.stageId).filter((id) => id !== TEAMWORK_BACKLOG_STAGE));
  return stages.find((stage) => ids.has(stage.id))?.name.trim() || null;
}

function strategyStatusOf(task: RoadmapTask, typed: string | undefined, stages: readonly TeamworkStage[]): string {
  if (task.status === "completed") return "Completed";
  if (stages.length > 0) return columnOf(task, stages) ?? "Backlog";
  return typed || "Not set";
}

function initiativeStatusOf(task: RoadmapTask, strategyStatus: string, stages: readonly TeamworkStage[]): string {
  if (task.status === "completed") return "Completed";
  const own = columnOf(task, stages) ?? descriptionFields(task.description).status;
  if (own) return own;
  if ((task.progress ?? 0) > 0 && !isDoneStatus(strategyStatus)) return "In Progress";
  return strategyStatus === "Not set" ? DEFAULT_INITIATIVE_STATUS : strategyStatus;
}

function toInitiative(task: RoadmapTask, strategyStatus: string, baseUrl: string, stages: readonly TeamworkStage[]): StrategyInitiative {
  const status = initiativeStatusOf(task, strategyStatus, stages);
  return {
    id: `tw-${task.id}`,
    name: task.name.trim(),
    done: isDoneStatus(status),
    status,
    startDate: day(task.startDate),
    dueDate: day(task.dueDate),
    url: taskLink(baseUrl, task.id),
  };
}

/**
 * How far a strategy has got: the share of its initiatives that are completed,
 * so the figure always agrees with the initiatives listed under it. A strategy
 * with no initiatives has nothing to count and reports nothing, unless the
 * strategy itself is completed.
 */
function workDoneOf(initiatives: readonly StrategyInitiative[], done: boolean): number | null {
  if (initiatives.length === 0) return done ? 100 : null;
  return Math.round((initiatives.filter((initiative) => initiative.done).length / initiatives.length) * 100);
}

/**
 * The strategies of the roadmap project, goal by goal in task-list order, then
 * in Teamwork's order within each goal. Task lists without tasks (such as
 * "General tasks") have no strategies and so no goal.
 */
export function mapRoadmap(
  tasklists: readonly RoadmapTasklist[],
  tasks: readonly RoadmapTask[],
  baseUrl: string,
  /** The SEO project's tasks, and the tags of both projects. */
  seoTasks: readonly RoadmapTask[],
  tags: TeamworkTags,
  /** The roadmap project's board columns; none when it has no board. */
  stages: readonly TeamworkStage[] = [],
): Strategy[] {
  const tagged = tasksByStrategy([...tasks.filter((task) => task.parentTaskId), ...seoTasks], tags);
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

  const strategyOf = strategyFinder(tops, tags);
  return cards.map(({ task, fields, goal, goalType }, index): Strategy => {
    const status = strategyStatusOf(task, fields.status, stages);
    const initiatives = (tagged.get(nameKey(task.name)) ?? []).map((item) => toInitiative(item, status, baseUrl, stages));
    const days = fields["timeline days"] ? Number.parseInt(fields["timeline days"], 10) : Number.NaN;
    return {
      id: `tw-${task.id}`,
      sortOrder: index,
      priority: goalType || goalTypes.get(goal) || "Other",
      goal,
      name: task.name.trim(),
      strategy: strategyOf(task),
      initiatives,
      startDate: day(task.startDate),
      endDate: day(task.dueDate),
      nextReview: day(fields["next review"]),
      duration: Number.isFinite(days) && days > 0 ? `${days} days` : null,
      kpiTarget: fields["kpi target"] ?? null,
      kpiCurrent: fields["kpi current"] ?? null,
      kpiUnit: fields["kpi unit"] ?? null,
      owner: fields["owner team"] ?? fields.owner ?? null,
      workProgress: workDoneOf(initiatives, isDoneStatus(status)),
      status,
      taskUrl: taskLink(baseUrl, task.id),
      updatedAt: task.updatedAt ?? "",
    };
  });
}

/**
 * Everything tagged "S <strategy>", by strategy, in the order the tags are
 * listed, strategies known only by their tag included. `strategies` is
 * mapRoadmap's result.
 */
export function mapTaggedInitiatives(
  strategies: readonly Strategy[],
  tasks: readonly RoadmapTask[],
  baseUrl: string,
  seoTasks: readonly RoadmapTask[],
  tags: TeamworkTags,
  stages: readonly TeamworkStage[] = [],
): TaggedInitiatives[] {
  const cardOf = new Map(strategies.map((strategy) => [strategy.id, strategy]));
  const tagged = tasksByStrategy([...tasks, ...seoTasks], tags);
  const names = new Map([...strategyTags(tags).values()].map((name) => [nameKey(name), name]));
  return [...names].flatMap(([key, name]) => {
    const items = tagged.get(key);
    if (!items) return [];
    const own = strategies.find((strategy) => nameKey(strategy.name) === key);
    // Without a card of its own, the strategy's status is that of the first card that belongs to it.
    const status = (own ?? strategies.find((strategy) => nameKey(strategy.strategy ?? "") === key))?.status ?? "Not set";
    return {
      strategy: own?.name ?? name,
      initiatives: items.map((item) => {
        const initiative = toInitiative(item, status, baseUrl, stages);
        const card = cardOf.get(initiative.id);
        // A tagged board card keeps the status the board gives it, Backlog included.
        return card && card.status !== "Not set" ? { ...initiative, status: card.status, done: isDoneStatus(card.status) } : initiative;
      }),
    };
  });
}
