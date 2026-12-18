/**
 * Requests to one website that back off when it says "too many requests".
 * The site's firewall answers 429 when the checks go too fast; without this a
 * quarter of the pages came back unread. One gate is shared by every worker of
 * a run, so a 429 slows the whole run down, not just the request that got it.
 */

export interface PoliteGate {
  /** Resolves once the run may send its next request. */
  ready(): Promise<void>;
  /** Holds every request back for `ms`. */
  pause(ms: number): void;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function createGate(): PoliteGate {
  let until = 0;
  return {
    async ready() {
      while (Date.now() < until) await sleep(until - Date.now());
    },
    pause(ms) {
      until = Math.max(until, Date.now() + ms);
    },
  };
}

/** Statuses that mean "slow down and ask again", not "this page is broken". */
const RETRYABLE = new Set([429, 503]);
const MAX_WAIT_MS = 15_000;
/** A request still gets this long even when the deadline is nearer, so it is not doomed from the start. */
const MIN_TIMEOUT_MS = 2000;

/**
 * How long to wait before asking again: the server's Retry-After (seconds or a
 * date) when it gives one, otherwise 2 s, 4 s, 8 s… Never more than 15 s.
 */
export function retryDelay(retryAfter: string | null, attempt: number, now = Date.now()): number {
  if (retryAfter) {
    const seconds = Number(retryAfter.trim());
    if (Number.isFinite(seconds) && seconds >= 0) return Math.min(MAX_WAIT_MS, seconds * 1000);
    const at = Date.parse(retryAfter);
    if (Number.isFinite(at)) return Math.min(MAX_WAIT_MS, Math.max(0, at - now));
  }
  return Math.min(MAX_WAIT_MS, 2000 * 2 ** attempt);
}

/**
 * fetch() through the gate. A 429 or 503 pauses the whole run and is asked
 * again up to `retries` times, unless the wait would pass `deadline`; then the
 * last answer is returned as it is, for the caller to count as "not checked".
 * Each attempt times out after `timeoutMs`, or at the deadline if sooner.
 */
export async function politeFetch(
  gate: PoliteGate,
  url: string,
  init: Omit<RequestInit, "signal">,
  {
    retries = 3,
    deadline = Number.POSITIVE_INFINITY,
    timeoutMs = 30_000,
  }: { retries?: number; deadline?: number; timeoutMs?: number } = {},
): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    await gate.ready();
    // Timed per attempt and from after the wait, so time spent held back by a 429
    // never counts against a request. Never past the run's deadline.
    const timeout = Math.max(MIN_TIMEOUT_MS, Math.min(timeoutMs, deadline - Date.now()));
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(timeout) });
    if (!RETRYABLE.has(response.status) || attempt >= retries) return response;
    const wait = retryDelay(response.headers.get("retry-after"), attempt);
    if (Date.now() + wait >= deadline) return response;
    await response.body?.cancel().catch(() => undefined);
    gate.pause(wait);
  }
}
