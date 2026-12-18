import "server-only";
import { fetchSearchConsoleRows } from "@/server/google/client";
import { isAgentLive } from "../live";
import { runAgent } from "../runs";
import { compareWeeks, rankWeeks, type QueryStats } from "./rules";

/**
 * The Keyword Rank Agent: each Monday it compares where the site showed up in
 * Google last week with the week before. The whole comparison is the run's
 * result (`agent_run`); there are no findings to review.
 */

export const RANK_AGENT = "search-console";

const toStats = (rows: Awaited<ReturnType<typeof fetchSearchConsoleRows>>): QueryStats[] =>
  rows.map((row) => ({ query: row.keys[0]!, clicks: row.clicks, impressions: row.impressions, position: row.position }));

export async function runRankAgent(): Promise<"ok" | "error" | "skipped"> {
  if (!isAgentLive(RANK_AGENT)) return "skipped";
  return runAgent(RANK_AGENT, async () => {
    const { week, previousWeek } = rankWeeks();
    const [current, previous] = await Promise.all([fetchSearchConsoleRows(week, ["query"]), fetchSearchConsoleRows(previousWeek, ["query"])]);
    if (current.length === 0 && previous.length === 0) throw new Error("Search Console returned no searches for the last two weeks.");
    return compareWeeks(toStats(current), toStats(previous), week, previousWeek);
  });
}
