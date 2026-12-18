import type { ISODate } from "./common";

/** One row of the roadmap's list: a card on the Teamwork board. */
export interface StrategyInitiative {
  id: string;
  name: string;
  done: boolean;
  /** Its column on the Teamwork board: "Planned", "In Progress", "Completed"… */
  status: string;
  startDate: ISODate | null;
  dueDate: ISODate | null;
  /** The task in Teamwork. */
  url: string | null;
}

/**
 * One card on the "SEO Roadmap" project's board in Teamwork: an initiative, or
 * a strategy's own card. Its task list is the goal it serves, its board column
 * the status, and the strategy, KPI, owner and links come from the "Key: value"
 * lines of its description.
 */
export interface Strategy {
  id: string;
  /** Goal order, then the strategy's order within the goal. */
  sortOrder: number;
  /** "Primary" or "Secondary" (the description's "Goal type"). */
  priority: string;
  /** The goal: the task list's name, e.g. "Lead Generation". */
  goal: string;
  /** The card's name, e.g. "Create BOFU page". */
  name: string;
  /** The strategy this board card is an initiative of ("Create SEO Funnels"); null when Teamwork does not say. */
  strategy: string | null;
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
  /** Work done, 0-100: the card's progress in Teamwork, 100 once it is completed. */
  workProgress: number | null;
  /** The task's board column in Teamwork ("Planned", "In Progress"), or "Completed" once the task is completed. */
  status: string;
  /** The strategy's task in Teamwork. */
  taskUrl: string | null;
  updatedAt: string;
}
