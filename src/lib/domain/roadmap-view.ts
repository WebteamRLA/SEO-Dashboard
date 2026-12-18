import type { Strategy, StrategyInitiative } from "@/lib/types/strategy";
import { groupByGoal, isDoneStatus, type GoalGroup } from "./strategy";

/** The statuses read from Teamwork, in workflow order, lower-cased. */
const STATUS_ORDER = ["backlog", "planned", "pending", "in progress", "in review", "completed"];

/**
 * The roadmap's list view: one row per initiative, grouped as the viewer
 * chooses, the way a ClickUp list groups tasks.
 */

export type RoadmapGroupBy = "status" | "goal" | "strategy";

export const ROADMAP_GROUP_BY: readonly { value: RoadmapGroupBy; label: string }[] = [
  // Shown as "None": every initiative, by status.
  { value: "status", label: "None" },
  { value: "goal", label: "Goal" },
  { value: "strategy", label: "Strategy" },
];

export type RoadmapColumn = "strategy" | "goal" | "goalType" | "start" | "due" | "owner" | "nextReview";

/** Every column the viewer can show or hide, in the order they appear. The initiative and its status always show. */
export const ROADMAP_COLUMNS: readonly { value: RoadmapColumn; label: string }[] = [
  { value: "strategy", label: "Strategy" },
  { value: "goal", label: "Goal" },
  { value: "goalType", label: "Goal type" },
  { value: "start", label: "Start date" },
  { value: "due", label: "Due date" },
  { value: "owner", label: "Owner" },
  { value: "nextReview", label: "Next review" },
];

export const DEFAULT_ROADMAP_COLUMNS: readonly RoadmapColumn[] = ["strategy", "goal", "due"];

export interface InitiativeRow {
  initiative: StrategyInitiative;
  /** The board card itself, with its goal, owner and review. */
  strategy: Strategy;
  strategyName: string | null;
}

export interface RowGroup {
  key: string;
  label: string;
  rows: InitiativeRow[];
  /** Set when grouped by goal. */
  goal?: GoalGroup;
  /** Set when grouped by status. */
  status?: string;
}

export interface RowSection {
  key: string;
  /** "Primary goals"; null when the groups need no heading above them. */
  label: string | null;
  groups: RowGroup[];
}

/**
 * Share of a set of initiative rows that are completed, as a percentage, or
 * null when there are none to count.
 */
export function rowsDone(rows: readonly InitiativeRow[]): number | null {
  if (rows.length === 0) return null;
  return Math.round((rows.filter((row) => row.initiative.done).length / rows.length) * 100);
}

function toRow(card: Strategy): InitiativeRow {
  return {
    strategy: card,
    strategyName: card.strategy,
    initiative: {
      id: card.id,
      name: card.name,
      done: isDoneStatus(card.status),
      status: card.status,
      startDate: card.startDate,
      dueDate: card.endDate,
      url: card.taskUrl,
    },
  };
}

/**
 * The initiatives on the roadmap's Teamwork board, in Teamwork's order. A
 * strategy's own card ("CRO Optimization" under CRO Optimization) only repeats
 * the strategy's name, so it is left out unless it is all the strategy has.
 */
export function initiativeRows(strategies: readonly Strategy[]): InitiativeRow[] {
  const isOwnCard = (card: Strategy) => card.name === card.strategy;
  const covered = new Set(strategies.filter((card) => !isOwnCard(card)).map((card) => card.strategy));
  return [...strategies]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .filter((card) => !isOwnCard(card) || !covered.has(card.strategy))
    .map(toRow);
}

/** "Primary" and "Secondary" first, any other goal type after. */
function priorityRank(priority: string): number {
  const value = priority.trim().toLowerCase();
  return value === "primary" ? 0 : value === "secondary" ? 1 : 2;
}

/**
 * The initiatives grouped for the list. By status: the board's columns in
 * workflow order, then any other, each only when an initiative is in it. By
 * goal: Primary goals, then Secondary goals, each goal a group. By strategy:
 * one group per strategy, the initiatives Teamwork gives none last.
 */
export function groupInitiatives(strategies: readonly Strategy[], groupBy: RoadmapGroupBy): RowSection[] {
  const rows = initiativeRows(strategies);

  if (groupBy === "goal") {
    const goals = groupByGoal(strategies);
    const ranks = [...new Set(goals.map((goal) => priorityRank(goal.priority)))].sort();
    return ranks.map((rank) => {
      const inRank = goals.filter((goal) => priorityRank(goal.priority) === rank);
      return {
        key: `goals-${rank}`,
        label: rank === 0 ? "Primary goals" : rank === 1 ? "Secondary goals" : "Other goals",
        groups: inRank.map((goal) => ({
          key: `goal-${goal.goal}`,
          label: goal.goal,
          goal,
          rows: rows.filter((row) => row.strategy.goal === goal.goal),
        })),
      };
    });
  }

  if (groupBy === "strategy") {
    const names = [...new Set(rows.map((row) => row.strategyName))].sort((a, b) => Number(a === null) - Number(b === null));
    const groups = names.map((name) => ({
      key: `strategy-${name ?? ""}`,
      label: name ?? "No strategy in Teamwork yet",
      rows: rows.filter((row) => row.strategyName === name),
    }));
    return [{ key: "strategies", label: null, groups }];
  }

  const present = [...new Set(rows.map((row) => row.initiative.status))];
  const rank = (status: string) => {
    const index = STATUS_ORDER.indexOf(status.trim().toLowerCase());
    return index === -1 ? STATUS_ORDER.length : index;
  };
  const groups = present
    .sort((a, b) => rank(a) - rank(b))
    .map((status) => ({ key: `status-${status.toLowerCase()}`, label: status, status, rows: rows.filter((row) => row.initiative.status === status) }));
  return [{ key: "status", label: null, groups }];
}

/** A saved choice of columns, cleaned of names this version does not know; the defaults when there is none. */
export function readColumns(saved: unknown): RoadmapColumn[] {
  if (!Array.isArray(saved)) return [...DEFAULT_ROADMAP_COLUMNS];
  const known = new Set<string>(ROADMAP_COLUMNS.map((column) => column.value));
  return ROADMAP_COLUMNS.map((column) => column.value).filter((value) => saved.includes(value) && known.has(value));
}

export function readGroupBy(saved: unknown): RoadmapGroupBy {
  return ROADMAP_GROUP_BY.some((option) => option.value === saved) ? (saved as RoadmapGroupBy) : "status";
}
