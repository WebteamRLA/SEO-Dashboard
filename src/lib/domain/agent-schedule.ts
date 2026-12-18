/** The next time a daily job at `hourUtc`:00 UTC runs, strictly after `now`. */
export function nextDailyRun(now: Date, hourUtc: number): Date {
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), hourUtc));
  if (next.getTime() <= now.getTime()) next.setUTCDate(next.getUTCDate() + 1);
  return next;
}

/** The next time a weekly job at `hourUtc`:`minuteUtc` UTC on `weekday` (0 is Sunday) runs, strictly after `now`. */
export function nextWeeklyRun(now: Date, weekday: number, hourUtc: number, minuteUtc = 0): Date {
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), hourUtc, minuteUtc));
  next.setUTCDate(next.getUTCDate() + ((weekday - next.getUTCDay() + 7) % 7));
  if (next.getTime() <= now.getTime()) next.setUTCDate(next.getUTCDate() + 7);
  return next;
}
