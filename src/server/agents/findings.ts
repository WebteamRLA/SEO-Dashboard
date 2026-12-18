/**
 * How a run changes the stored findings of a page-level agent. Pure and
 * tested; the same rules as the Broken Link Agent's:
 * - dismissed stays dismissed; sent stays sent until the issue is gone;
 * - an issue is fixed only when its page was read this run, its type was
 *   judged this run, and it was not found again;
 * - a fixed issue that comes back opens again.
 */

export type StoredState = "open" | "sent" | "dismissed" | "fixed";

export interface Stored<T extends string> {
  id: string;
  url: string;
  type: T;
  state: StoredState;
}

export interface Found<T extends string> {
  url: string;
  type: T;
  detail: string | null;
  context: string | null;
}

export interface FindingChanges<T extends string> {
  create: Found<T>[];
  seen: (Found<T> & { id: string; reopen: boolean })[];
  fixed: string[];
}

const key = (url: string, type: string) => `${url}\n${type}`;

export function reconcileFindings<T extends string>(
  stored: readonly Stored<T>[],
  found: readonly Found<T>[],
  readPages: ReadonlySet<string>,
  judged: ReadonlySet<T>,
): FindingChanges<T> {
  const byKey = new Map(stored.map((item) => [key(item.url, item.type), item]));
  const foundKeys = new Set<string>();
  const changes: FindingChanges<T> = { create: [], seen: [], fixed: [] };
  for (const item of found) {
    const k = key(item.url, item.type);
    if (foundKeys.has(k)) continue;
    foundKeys.add(k);
    const existing = byKey.get(k);
    if (existing) changes.seen.push({ ...item, id: existing.id, reopen: existing.state === "fixed" });
    else changes.create.push(item);
  }
  for (const item of stored) {
    if (item.state !== "open" && item.state !== "sent") continue;
    if (!readPages.has(item.url) || !judged.has(item.type)) continue;
    if (!foundKeys.has(key(item.url, item.type))) changes.fixed.push(item.id);
  }
  return changes;
}
