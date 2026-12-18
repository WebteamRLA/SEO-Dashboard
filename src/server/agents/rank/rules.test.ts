import { describe, expect, it } from "vitest";
import { compareWeeks, movementOf, rankWeeks } from "./rules";

const row = (query: string, position: number, impressions = 50, clicks = 1) => ({ query, position, impressions, clicks });
const WEEK = { from: "2026-12-07", to: "2026-12-13" };
const PREV = { from: "2026-11-30", to: "2026-12-06" };

describe("movementOf", () => {
  it("needs a move of three positions with enough impressions in both weeks", () => {
    expect(movementOf(row("a", 12), row("a", 16))).toBe("up");
    expect(movementOf(row("a", 18), row("a", 14))).toBe("down");
    expect(movementOf(row("a", 12), row("a", 14))).toBeNull();
    expect(movementOf(row("a", 12, 5), row("a", 30))).toBeNull();
  });

  it("names crossing into or out of the top 10 first", () => {
    expect(movementOf(row("a", 9.2), row("a", 10.4))).toBe("entered-top-10");
    expect(movementOf(row("a", 9.9), row("a", 10.1))).toBeNull();
    expect(movementOf(row("a", 11), row("a", 4))).toBe("left-top-10");
  });

  it("names new and lost searches only when they were shown often", () => {
    expect(movementOf(row("a", 20), undefined)).toBe("new");
    expect(movementOf(undefined, row("a", 20))).toBe("lost");
    expect(movementOf(row("a", 20, 4), undefined)).toBeNull();
  });
});

describe("compareWeeks", () => {
  it("counts movements, totals each week and lists movers first", () => {
    const result = compareWeeks(
      [row("steady", 2, 500, 40), row("climber", 8, 100, 3), row("faller", 30, 60), row("fresh", 15, 40)],
      [row("steady", 2.2, 480, 38), row("climber", 14, 90), row("faller", 20, 70), row("gone", 6, 30)],
      WEEK,
      PREV,
    );
    expect(result.counts).toEqual({ up: 0, down: 1, "entered-top-10": 1, "left-top-10": 0, new: 1, lost: 1 });
    expect(result.keywords.map((keyword) => [keyword.query, keyword.movement])).toEqual([
      ["climber", "entered-top-10"],
      ["faller", "down"],
      ["fresh", "new"],
      ["gone", "lost"],
      ["steady", null],
    ]);
    expect(result.keywords[0]).toMatchObject({ position: 8, previousPosition: 14, change: 6 });
    expect(result.totals).toEqual({ keywords: 4, top3: 1, top10: 2, clicks: 45, impressions: 700 });
    expect(result.previousTotals.top10).toBe(2);
    expect(result.omitted).toBe(0);
  });
});

describe("rankWeeks", () => {
  it("ends the week three days ago and compares the seven days before", () => {
    expect(rankWeeks(new Date("2026-12-16T07:00:00Z"))).toEqual({ week: WEEK, previousWeek: PREV });
  });
});
