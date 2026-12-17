import { DEFAULT_INITIATIVE_STATUS } from "@/lib/domain/strategy";
import type { Strategy, StrategyInitiative } from "@/lib/types";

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
 *   KPI unit, KPI current, Owner team, Status, Next review and Timeline days.
 *   Other lines, such as links to outside documents, are ignored.
 * - An initiative's status is what Teamwork holds: Completed when the task
 *   is completed, else its description's "Status:" line (Pending, In Review…),
 *   else In Progress when its progress is above 0, else its strategy's status
 *   (the one the board shows), else Not started.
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

/** A name as letters and digits only, so the tag "S AEO GEO" finds the strategy "AEO/GEO". */
const nameKey = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** Open tasks first, then by due date, undated last. */
const byDue = (a: RoadmapTask, b: RoadmapTask) =>
  Number(a.status === "completed") - Number(b.status === "completed") ||
  (day(a.dueDate) ?? "9999").localeCompare(day(b.dueDate) ?? "9999") ||
  a.id - b.id;

/** The tasks carrying an "S <strategy>" tag, by the strategy name's key. */
function tasksByStrategy(tasks: readonly RoadmapTask[], tags: TeamworkTags): Map<string, RoadmapTask[]> {
  const strategyOfTag = new Map<number, string>();
  for (const tag of Object.values(tags)) {
    const name = /^S\s+(.+)$/.exec(tag.name?.trim() ?? "")?.[1];
    if (name) strategyOfTag.set(tag.id, nameKey(name));
  }
  const found = new Map<string, RoadmapTask[]>();
  for (const task of [...tasks].sort(byDue)) {
    for (const key of new Set((task.tagIds ?? []).flatMap((id) => strategyOfTag.get(id) ?? []))) {
      found.set(key, [...(found.get(key) ?? []), task]);
    }
  }
  return found;
}

function toInitiative(task: RoadmapTask, strategyStatus: string, baseUrl: string): StrategyInitiative {
  const done = task.status === "completed";
  return {
    id: `tw-${task.id}`,
    name: task.name.trim(),
    done,
    status: done
      ? "Completed"
      : descriptionFields(task.description).status ||
        ((task.progress ?? 0) > 0 ? "In Progress" : strategyStatus === "Not set" ? DEFAULT_INITIATIVE_STATUS : strategyStatus),
    startDate: day(task.startDate),
    dueDate: day(task.dueDate),
    url: taskLink(baseUrl, task.id),
  };
}

/**
 * How far a strategy has got: the share of its initiatives that are completed,
 * so the figure always agrees with the initiatives listed under it. A strategy
 * with no initiatives has nothing to count and reports nothing, unless Teamwork
 * has the strategy itself completed.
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
): Strategy[] {
  const tagged = tasksByStrategy([...tasks.filter((task) => task.parentTaskId), ...seoTasks], tags);
  const listOrder = new Map(tasklists.map((list, index) => [list.id, index]));
  const listName = new Map(tasklists.map((list) => [list.id, list.name.trim()]));

  const tops = tasks
    .filter((task) => !task.parentTaskId)
    .sort((a, b) => (listOrder.get(a.tasklistId ?? -1) ?? 999) - (listOrder.get(b.tasklistId ?? -1) ?? 999) || byOrder(a, b));

  return tops.map((task, index): Strategy => {
    const fields = descriptionFields(task.description);
    const done = task.status === "completed";
    const status = done ? "Completed" : fields.status || "Not set";
    const initiatives = (tagged.get(nameKey(task.name)) ?? []).map((item) => toInitiative(item, status, baseUrl));
    const days = fields["timeline days"] ? Number.parseInt(fields["timeline days"], 10) : Number.NaN;
    return {
      id: `tw-${task.id}`,
      sortOrder: index,
      priority: (fields["goal type"] ?? "").replace(/\s*goal$/i, "") || "Other",
      goal: listName.get(task.tasklistId ?? -1) || fields.goal || "Other",
      name: task.name.trim(),
      initiatives,
      startDate: day(task.startDate),
      endDate: day(task.dueDate),
      nextReview: day(fields["next review"]),
      duration: Number.isFinite(days) && days > 0 ? `${days} days` : null,
      kpiTarget: fields["kpi target"] ?? null,
      kpiCurrent: fields["kpi current"] ?? null,
      kpiUnit: fields["kpi unit"] ?? null,
      owner: fields["owner team"] ?? fields.owner ?? null,
      workProgress: workDoneOf(initiatives, done),
      status,
      taskUrl: taskLink(baseUrl, task.id),
      updatedAt: task.updatedAt ?? "",
    };
  });
}
