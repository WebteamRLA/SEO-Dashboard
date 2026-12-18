import type { Strategy, StrategyInitiative, TaggedInitiatives } from "@/lib/types/strategy";
import { groupByGoal, isDoneStatus, type GoalGroup } from "./strategy";

/** The statuses read from Teamwork, in workflow order, lower-cased. */
const STATUS_ORDER = ["backlog", "planned", "pending", "in progress", "in review", "completed"];

/**
 * The roadmap's list view: one row per initiative, grouped as the viewer
 * chooses, the way a ClickUp list groups tasks.
 */

export type RoadmapGroupBy = "status" | "goal" | "strategy";

export const ROADMAP_GROUP_BY: readonly { value: RoadmapGroupBy; label: string }[] = [
  // Shown as "None": everything on the roadmap, by status.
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
  /** The board card its goal, owner and review come from: itself, or its strategy's card for a tagged task. */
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

/** Every card on the roadmap's Teamwork board as an initiative of its own, in Teamwork's order. */
export function boardRows(strategies: readonly Strategy[]): InitiativeRow[] {
  return [...strategies]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((strategy) => ({
      strategy,
      strategyName: strategy.strategy,
      initiative: {
        id: strategy.id,
        name: strategy.name,
        done: isDoneStatus(strategy.status),
        status: strategy.status,
        startDate: strategy.startDate,
        dueDate: strategy.endDate,
        url: strategy.taskUrl,
      },
    }));
}

/**
 * What is tagged "S <strategy>" for one strategy, with the board card its goal
 * and owner come from: its own, else any of its cards. Nothing when the strategy
 * has no card on the board, as its tasks would have no goal.
 */
function taggedRows(entry: TaggedInitiatives, cards: readonly InitiativeRow[]): InitiativeRow[] {
  const own = cards.filter((row) => row.strategyName === entry.strategy);
  const card = (own.find((row) => row.strategy.name === entry.strategy) ?? own[0])?.strategy;
  if (!card) return [];
  return entry.initiatives.map((initiative) => ({ initiative, strategy: card, strategyName: entry.strategy }));
}

/**
 * The rows without a strategy's own card ("CRO Optimization" under CRO
 * Optimization), which only repeats the strategy's name. It stays when the list
 * has nothing else of that strategy, so no strategy goes missing.
 */
function withoutStrategyCards(rows: readonly InitiativeRow[]): InitiativeRow[] {
  const isOwnCard = (row: InitiativeRow) => row.initiative.id === row.strategy.id && row.strategy.name === row.strategyName;
  const covered = new Set(rows.filter((row) => !isOwnCard(row)).map((row) => row.strategyName));
  return rows.filter((row) => !isOwnCard(row) || !covered.has(row.strategyName));
}

/** Everything on the roadmap, each once: the board's cards, then the tasks tagged "S <strategy>". */
export function allRows(strategies: readonly Strategy[], tagged: readonly TaggedInitiatives[]): InitiativeRow[] {
  const cards = boardRows(strategies);
  const rows = new Map<string, InitiativeRow>(cards.map((row) => [row.initiative.id, row]));
  for (const row of tagged.flatMap((entry) => taggedRows(entry, cards))) {
    if (!rows.has(row.initiative.id)) rows.set(row.initiative.id, row);
  }
  return withoutStrategyCards([...rows.values()]);
}

/**
 * The initiatives by strategy. A strategy with anything tagged "S <strategy>"
 * lists what is tagged; one with nothing tagged lists its cards from the board.
 * Cards whose strategy Teamwork does not say come last.
 */
function strategyGroups(cards: readonly InitiativeRow[], tagged: readonly TaggedInitiatives[]): RowGroup[] {
  const taggedBy = new Map(tagged.map((entry) => [entry.strategy, taggedRows(entry, cards)]));
  const names = new Set(cards.flatMap((row) => row.strategyName ?? []));
  const groups = [...names].map(
    (name): RowGroup => ({
      key: `strategy-${name}`,
      label: name,
      rows: taggedBy.get(name) ?? withoutStrategyCards(cards.filter((row) => row.strategyName === name)),
    }),
  );
  const unlinked = cards.filter((row) => row.strategyName === null);
  return unlinked.length > 0 ? [...groups, { key: "strategy-none", label: "No strategy in Teamwork yet", rows: unlinked }] : groups;
}

/** "Primary" and "Secondary" first, any other goal type after. */
function priorityRank(priority: string): number {
  const value = priority.trim().toLowerCase();
  return value === "primary" ? 0 : value === "secondary" ? 1 : 2;
}

/**
 * The initiatives grouped for the list. By status: every card on the Teamwork
 * board and every task tagged "S <strategy>", in workflow order, then any other
 * status, each only when something has it. By goal, the board's cards only:
 * Primary goals, then Secondary goals, each goal a group. By strategy:
 * see strategyGroups.
 */
export function groupInitiatives(
  strategies: readonly Strategy[],
  groupBy: RoadmapGroupBy,
  tagged: readonly TaggedInitiatives[] = [],
): RowSection[] {
  const rows = boardRows(strategies);

  if (groupBy === "goal") {
    const goals = groupByGoal(strategies);
    const cards = withoutStrategyCards(rows);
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
          rows: cards.filter((row) => row.strategy.goal === goal.goal),
        })),
      };
    });
  }

  if (groupBy === "strategy") return [{ key: "strategies", label: null, groups: strategyGroups(rows, tagged) }];

  const everything = allRows(strategies, tagged);
  const present = [...new Set(everything.map((row) => row.initiative.status))];
  const rank = (status: string) => {
    const index = STATUS_ORDER.indexOf(status.trim().toLowerCase());
    return index === -1 ? STATUS_ORDER.length : index;
  };
  const groups = present
    .sort((a, b) => rank(a) - rank(b))
    .map((status) => ({ key: `status-${status.toLowerCase()}`, label: status, status, rows: everything.filter((row) => row.initiative.status === status) }));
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
