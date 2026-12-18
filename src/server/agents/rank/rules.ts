/**
 * The Keyword Rank Agent's rules. Pure and tested: it compares the searches
 * we showed up for in the last complete week with the week before.
 */

export interface QueryStats {
  query: string;
  clicks: number;
  impressions: number;
  position: number;
}

export type Movement = "up" | "down" | "entered-top-10" | "left-top-10" | "new" | "lost";

export interface RankedKeyword {
  query: string;
  clicks: number;
  impressions: number;
  /** Average position this week; null when the search no longer shows us. */
  position: number | null;
  previousPosition: number | null;
  /** Positive is better (moved up the page). Null when either week is missing. */
  change: number | null;
  movement: Movement | null;
}

export interface RankRunResult {
  week: { from: string; to: string };
  previousWeek: { from: string; to: string };
  totals: { keywords: number; top3: number; top10: number; clicks: number; impressions: number };
  previousTotals: { keywords: number; top3: number; top10: number; clicks: number; impressions: number };
  counts: Record<Movement, number>;
  /** Keywords with a movement first, then the most shown. */
  keywords: RankedKeyword[];
  /** Keywords left out of `keywords` to keep the run small. */
  omitted: number;
}

/** A move counts when the average position changed by at least this much. */
export const MIN_MOVE = 3;
/** Crossing the top-10 line counts from this much; 10.1 to 9.9 is noise. */
export const MIN_CROSSING = 1;
/** Impressions a week needs, in both weeks, before a move counts: fewer is noise. */
export const MIN_IMPRESSIONS = 10;
const MAX_STORED = 1000;

const round = (value: number) => Math.round(value * 10) / 10;

function totals(rows: readonly QueryStats[]) {
  return {
    keywords: rows.length,
    top3: rows.filter((row) => row.position <= 3).length,
    top10: rows.filter((row) => row.position <= 10).length,
    clicks: rows.reduce((sum, row) => sum + row.clicks, 0),
    impressions: rows.reduce((sum, row) => sum + row.impressions, 0),
  };
}

export function movementOf(now: QueryStats | undefined, before: QueryStats | undefined): Movement | null {
  if (now && !before) return now.impressions >= MIN_IMPRESSIONS ? "new" : null;
  if (!now && before) return before.impressions >= MIN_IMPRESSIONS ? "lost" : null;
  if (!now || !before) return null;
  if (now.impressions < MIN_IMPRESSIONS || before.impressions < MIN_IMPRESSIONS) return null;
  const nowTop = now.position <= 10;
  const beforeTop = before.position <= 10;
  const change = before.position - now.position;
  if (nowTop && !beforeTop && change >= MIN_CROSSING) return "entered-top-10";
  if (!nowTop && beforeTop && change <= -MIN_CROSSING) return "left-top-10";
  if (change >= MIN_MOVE) return "up";
  if (change <= -MIN_MOVE) return "down";
  return null;
}

const ORDER: Record<Movement, number> = { "entered-top-10": 0, "left-top-10": 1, up: 2, down: 3, new: 4, lost: 5 };

export function compareWeeks(
  current: readonly QueryStats[],
  previous: readonly QueryStats[],
  week: RankRunResult["week"],
  previousWeek: RankRunResult["previousWeek"],
): RankRunResult {
  const now = new Map(current.map((row) => [row.query, row]));
  const before = new Map(previous.map((row) => [row.query, row]));
  const queries = new Set([...now.keys(), ...before.keys()]);
  const counts: Record<Movement, number> = { up: 0, down: 0, "entered-top-10": 0, "left-top-10": 0, new: 0, lost: 0 };

  const keywords: RankedKeyword[] = [...queries].map((query) => {
    const a = now.get(query);
    const b = before.get(query);
    const movement = movementOf(a, b);
    if (movement) counts[movement] += 1;
    return {
      query,
      clicks: a?.clicks ?? 0,
      impressions: a?.impressions ?? 0,
      position: a ? round(a.position) : null,
      previousPosition: b ? round(b.position) : null,
      change: a && b ? round(b.position - a.position) : null,
      movement,
    };
  });

  // Lost keywords sort by last week's impressions, so the ones that mattered show first.
  const weight = (keyword: RankedKeyword) => keyword.impressions || (before.get(keyword.query)?.impressions ?? 0);
  keywords.sort((x, y) => {
    if (x.movement && y.movement) return ORDER[x.movement] - ORDER[y.movement] || weight(y) - weight(x);
    if (x.movement || y.movement) return x.movement ? -1 : 1;
    return weight(y) - weight(x) || x.query.localeCompare(y.query);
  });

  const kept = keywords.slice(0, MAX_STORED);
  return {
    week,
    previousWeek,
    totals: totals(current),
    previousTotals: totals(previous),
    counts,
    keywords: kept,
    omitted: keywords.length - kept.length,
  };
}

/**
 * The last complete week Search Console has settled figures for (ending three
 * days ago) and the seven days before it, as YYYY-MM-DD.
 */
export function rankWeeks(now = new Date()): { week: RankRunResult["week"]; previousWeek: RankRunResult["previousWeek"] } {
  const day = (offset: number) => new Date(now.getTime() - offset * 86_400_000).toISOString().slice(0, 10);
  return { week: { from: day(9), to: day(3) }, previousWeek: { from: day(16), to: day(10) } };
}
