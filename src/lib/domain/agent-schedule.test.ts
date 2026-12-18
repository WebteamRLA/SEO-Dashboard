import { describe, expect, it } from "vitest";
import { nextDailyRun, nextWeeklyRun } from "./agent-schedule";

describe("nextDailyRun", () => {
  it("is later today before the hour, tomorrow after it", () => {
    expect(nextDailyRun(new Date("2026-12-18T05:59:00Z"), 6).toISOString()).toBe("2026-12-18T06:00:00.000Z");
    expect(nextDailyRun(new Date("2026-12-18T06:00:00Z"), 6).toISOString()).toBe("2026-12-19T06:00:00.000Z");
    expect(nextDailyRun(new Date("2026-12-31T23:00:00Z"), 6).toISOString()).toBe("2027-01-01T06:00:00.000Z");
  });
});

describe("nextWeeklyRun", () => {
  it("is the coming Monday, or a week later once this Monday's run has passed", () => {
    expect(nextWeeklyRun(new Date("2026-12-18T12:00:00Z"), 1, 7, 30).toISOString()).toBe("2026-12-21T07:30:00.000Z");
    expect(nextWeeklyRun(new Date("2026-12-21T07:29:00Z"), 1, 7, 30).toISOString()).toBe("2026-12-21T07:30:00.000Z");
    expect(nextWeeklyRun(new Date("2026-12-21T07:30:00Z"), 1, 7, 30).toISOString()).toBe("2026-12-28T07:30:00.000Z");
  });
});
