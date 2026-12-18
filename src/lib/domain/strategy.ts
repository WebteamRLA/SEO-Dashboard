import type { Strategy } from "@/lib/types/strategy";

/**
 * KPI maths for the SEO strategy roadmap. Targets and current values are free
 * text from Teamwork ("15", "40-50", "$30K", "0.8"), so the number is read out
 * of the text.
 */

/**
 * The status of an open initiative with no status, no progress and no
 * strategy status in Teamwork. Statuses are read from Teamwork, never set here.
 */
export const DEFAULT_INITIATIVE_STATUS = "Planned";

/** True for a status that means the work is finished. */
export const isDoneStatus = (status: string) => /^(completed|done)$/i.test(status.trim());

const NUMBER = String.raw`(\d[\d,]*(?:\.\d+)?)\s*([kKmM])?`;
const KPI_PATTERN = new RegExp(String.raw`\$?\s*${NUMBER}(?:\s*[-–]\s*\$?\s*${NUMBER})?`);

function toNumber(digits: string, suffix: string | undefined): number {
  const value = Number(digits.replace(/,/g, ""));
  if (suffix === "k" || suffix === "K") return value * 1_000;
  if (suffix === "m" || suffix === "M") return value * 1_000_000;
  return value;
}

/**
 * The number in a KPI text, or null when there is none. A range ("40-50")
 * reads as its lower end, the point at which the goal counts as met.
 */
export function parseKpi(text: string | null | undefined): number | null {
  if (!text) return null;
  const match = KPI_PATTERN.exec(text);
  if (!match?.[1]) return null;
  const value = toNumber(match[1], match[2]);
  return Number.isFinite(value) ? value : null;
}

/**
 * How much of the KPI target the current value reaches, in whole percent.
 * Null when either side has no number, or the target is zero. Can exceed 100.
 */
export function goalAchievement(target: string | null | undefined, current: string | null | undefined): number | null {
  const goal = parseKpi(target);
  const now = parseKpi(current);
  if (goal === null || now === null || goal <= 0) return null;
  return Math.round((now / goal) * 100);
}

export interface StrategySummary {
  total: number;
  inProgress: number;
  planned: number;
  completed: number;
  /** Mean goal achievement over strategies with a measurable KPI, each capped at 100. */
  averageAchievement: number | null;
  measured: number;
  /** Mean work progress over strategies that report one. */
  averageWork: number | null;
}

const isStatus = (strategy: Strategy, status: string) => strategy.status.trim().toLowerCase() === status;

const mean = (values: readonly number[]) =>
  values.length === 0 ? null : Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);

export function summarizeStrategies(strategies: readonly Strategy[]): StrategySummary {
  const achievements = strategies
    .map((strategy) => goalAchievement(strategy.kpiTarget, strategy.kpiCurrent))
    .filter((value): value is number => value !== null)
    .map((value) => Math.min(100, value));
  return {
    total: strategies.length,
    inProgress: strategies.filter((strategy) => isStatus(strategy, "in progress")).length,
    planned: strategies.filter((strategy) => isStatus(strategy, "planned")).length,
    completed: strategies.filter((strategy) => isDoneStatus(strategy.status)).length,
    averageAchievement: mean(achievements),
    measured: achievements.length,
    averageWork: mean(strategies.map((strategy) => strategy.workProgress).filter((value): value is number => value !== null)),
  };
}

export interface GoalProgress {
  /** Sum of the counted strategies' current values; null when none has one yet. */
  current: number | null;
  /** Sum of the counted strategies' targets; null when no strategy has a target. */
  target: number | null;
  /** The unit the sum is in, as the first counted strategy writes it ("leads/month"). */
  unit: string | null;
  /** current / target in whole percent; can exceed 100. */
  achieved: number | null;
  /** Strategies added up: those whose KPI is in the goal's main unit. */
  counted: number;
  /** current and target to show: as the strategy writes them ("40-50") when only one is counted, else the sums. */
  currentText: string | null;
  targetText: string | null;
  /** Units of strategies left out of the sum because they measure something else. */
  otherUnits: string[];
}

const unitKey = (unit: string | null) => (unit ?? "").trim().toLowerCase();

/** The key held by the most entries; on a tie, the one counted first. */
function mostCommon(keys: readonly string[]): string {
  const tally = new Map<string, number>();
  for (const key of keys) tally.set(key, (tally.get(key) ?? 0) + 1);
  return [...tally.entries()].reduce((best, entry) => (entry[1] > best[1] ? entry : best))[0];
}

/**
 * How far a goal is, from its strategies' KPIs. Strategies measured in the
 * same unit are added up: four lead strategies aiming at 15 + 35 + 2 + 5
 * leads/month with 4 so far make 4 of 57 (7%). The goal's unit is the one most
 * of its strategies use; strategies in another unit are named, not added. A
 * missing current value counts as 0 once any counted strategy has one.
 */
export function goalProgress(strategies: readonly Strategy[]): GoalProgress {
  const measured = strategies.filter((strategy) => parseKpi(strategy.kpiTarget) !== null);
  if (measured.length === 0) {
    return { current: null, target: null, unit: null, achieved: null, counted: 0, currentText: null, targetText: null, otherUnits: [] };
  }
  const main = mostCommon(measured.map((strategy) => unitKey(strategy.kpiUnit)));
  const counted = measured.filter((strategy) => unitKey(strategy.kpiUnit) === main);
  const target = counted.reduce((sum, strategy) => sum + (parseKpi(strategy.kpiTarget) ?? 0), 0);
  const known = counted.filter((strategy) => parseKpi(strategy.kpiCurrent) !== null);
  const current = known.length === 0 ? null : known.reduce((sum, strategy) => sum + (parseKpi(strategy.kpiCurrent) ?? 0), 0);
  const others = measured.filter((strategy) => unitKey(strategy.kpiUnit) !== main);
  return {
    current,
    target,
    unit: counted[0]?.kpiUnit?.trim() || null,
    achieved: current === null || target <= 0 ? null : Math.round((current / target) * 100),
    counted: counted.length,
    currentText: counted.length === 1 ? counted[0]!.kpiCurrent : current === null ? null : String(current),
    targetText: counted.length === 1 ? counted[0]!.kpiTarget : String(target),
    otherUnits: [...new Set(others.map((strategy) => strategy.kpiUnit?.trim() || "no unit"))],
  };
}

export interface GoalGroup {
  goal: string;
  /** "Primary" or "Secondary": the one most of its strategies carry. */
  priority: string;
  strategies: Strategy[];
  progress: GoalProgress;
  initiatives: { done: number; total: number };
}

/** Strategies grouped by goal, goals in Teamwork's task-list order, strategies in their own order. */
export function groupByGoal(strategies: readonly Strategy[]): GoalGroup[] {
  const goals = new Map<string, Strategy[]>();
  for (const strategy of [...strategies].sort((a, b) => a.sortOrder - b.sortOrder)) {
    goals.set(strategy.goal, [...(goals.get(strategy.goal) ?? []), strategy]);
  }
  return [...goals.entries()].map(([goal, items]) => {
    const initiatives = items.flatMap((item) => item.initiatives);
    return {
      goal,
      priority: mostCommon(items.map((item) => item.priority)),
      strategies: items,
      progress: goalProgress(items),
      initiatives: { done: initiatives.filter((initiative) => initiative.done).length, total: initiatives.length },
    };
  });
}

/**
 * A KPI value with its unit, for reading: "4 leads/month", "0.4%",
 * "$10,000/month". Values that are not a plain number ("40-50") stay as written.
 */
export function kpiText(value: string | number | null, unit: string | null): string {
  if (value === null || value === "") return "—";
  const plain = typeof value === "number" ? value : /^\d+(\.\d+)?$/.test(value.trim()) ? Number(value) : null;
  const shown = plain === null ? String(value).trim() : plain.toLocaleString("en-US", { maximumFractionDigits: 2 });
  const suffix = (unit ?? "").trim();
  if (!suffix) return shown;
  if (suffix === "%") return `${shown}%`;
  if (suffix.startsWith("$")) return `$${shown}${suffix.slice(1)}`;
  return `${shown} ${suffix}`;
}

/** "Overdue" when the next review date has passed, so stale strategies stand out. */
export function reviewState(nextReview: string | null, today: string): "overdue" | "due" | null {
  if (!nextReview) return null;
  return nextReview < today ? "overdue" : "due";
}
