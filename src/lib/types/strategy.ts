import type { ISODate } from "./common";

/** One piece of work under a strategy: a subtask of its task in Teamwork, or an SEO project task tagged "S <strategy>". */
export interface StrategyInitiative {
  id: string;
  name: string;
  done: boolean;
  /** "Planned", "In Progress", or "Completed" once the subtask is completed: from its description's "Status:" line. */
  status: string;
  startDate: ISODate | null;
  dueDate: ISODate | null;
  /** The task in Teamwork. */
  url: string | null;
}

/**
 * One SEO strategy from the "SEO Roadmap" project in Teamwork: a top-level
 * task. Its task list is the goal it serves, its subtasks are its initiatives,
 * and the KPI, owner, status and links come from the "Key: value" lines of its
 * description.
 */
export interface Strategy {
  id: string;
  /** Goal order, then the strategy's order within the goal. */
  sortOrder: number;
  /** "Primary" or "Secondary" (the description's "Goal type"). */
  priority: string;
  /** The goal: the task list's name, e.g. "Lead Generation". */
  goal: string;
  /** The strategy: the task's name, e.g. "Create SEO Funnels". */
  name: string;
  initiatives: StrategyInitiative[];
  startDate: ISODate | null;
  endDate: ISODate | null;
  nextReview: ISODate | null;
  /** "90 days". */
  duration: string | null;
  /** The KPI target as written, without its unit: "15", "40-50", "0.8". */
  kpiTarget: string | null;
  kpiCurrent: string | null;
  /** "leads/month", "%", "$/month". */
  kpiUnit: string | null;
  owner: string | null;
  /** Work done, 0-100: the task's progress in Teamwork. */
  workProgress: number | null;
  /** "In Progress", "Planned", or "Completed" once the task is completed. */
  status: string;
  /** The strategy's task in Teamwork. */
  taskUrl: string | null;
  updatedAt: string;
}
