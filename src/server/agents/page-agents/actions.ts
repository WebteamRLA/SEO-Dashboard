"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { KeywordAnalysis } from "@/lib/domain/keyword-density";
import { getSessionUser } from "@/server/auth/session";
import { createDb, releaseDb } from "@/server/db/client";
import { createSeoTask, nothingCreated } from "@/server/teamwork/seo-tasks";
import type { ActionResult } from "../broken-links/actions";
import { ISSUES, isPageIssueType, type FocusKeyword } from "./catalog";
import { pageFindingTask } from "./task-text";

/**
 * What the team does with the page agents' findings (SEO Title & Meta,
 * Keyword Density). Every action takes a list, because one kind of issue is
 * often on many pages. Admins and managers review.
 */

const MAX_AT_ONCE = 500;
const idsSchema = z.array(z.string().uuid()).min(1).max(MAX_AT_ONCE);
const NOT_FOUND = { status: "error", message: "Those findings were not found." } as const;

const refresh = () => {
  revalidatePath("/ai-agents/meta-tags");
  revalidatePath("/ai-agents/keyword-density");
};

async function reviewer() {
  const user = await getSessionUser();
  return user && (user.role === "admin" || user.role === "manager") ? user : null;
}

async function change(ids: string[], from: string[], data: (name: string) => object, done: (count: number) => string): Promise<ActionResult> {
  const user = await reviewer();
  if (!user) return { status: "error", message: "Only admins and managers can review findings." };
  if (!idsSchema.safeParse(ids).success) return NOT_FOUND;
  const db = createDb();
  let count: number;
  try {
    ({ count } = await db.agentFinding.updateMany({ where: { id: { in: ids }, state: { in: from } }, data: data(user.name) }));
  } finally {
    await releaseDb(db);
  }
  refresh();
  if (count === 0) return { status: "error", message: "That changed in the meantime. Reload to see it." };
  return { status: "ok", message: done(count) };
}

const some = (count: number, word: string) => (count === 1 ? `${word}.` : `${word}: ${count} findings.`);

export async function dismissPageFindings(ids: string[]): Promise<ActionResult> {
  return change(ids, ["open", "sent"], (name) => ({ state: "dismissed", resolvedAt: new Date(), updatedBy: name }), (n) => some(n, "Dismissed"));
}

export async function markPageFindingsFixed(ids: string[]): Promise<ActionResult> {
  return change(ids, ["open", "sent"], (name) => ({ state: "fixed", resolvedAt: new Date(), updatedBy: name }), (n) => some(n, "Marked as fixed"));
}

/** An old Teamwork task belongs to the earlier issue; a reopened finding gets a new one. */
export async function reopenPageFindings(ids: string[]): Promise<ActionResult> {
  return change(ids, ["dismissed", "fixed"], (name) => ({ state: "open", resolvedAt: null, updatedBy: name, teamworkTaskId: null }), (n) => some(n, "Moved back to open"));
}

/**
 * Adds one Teamwork task for the findings, all of the same kind, and marks
 * them "sent". They are claimed first, so two quick clicks make one task; a
 * failure undoes the claim unless a finding changed meanwhile.
 */
export async function sendPageFindingsToTasks(ids: string[]): Promise<ActionResult> {
  const user = await reviewer();
  if (!user) return { status: "error", message: "Only admins and managers can send findings to Tasks." };
  if (!idsSchema.safeParse(ids).success) return NOT_FOUND;

  const db = createDb();
  try {
    const kinds = await db.agentFinding.findMany({ where: { id: { in: ids } }, select: { type: true }, distinct: ["type"] });
    const type = kinds[0]?.type;
    if (!type || !isPageIssueType(type)) return NOT_FOUND;
    if (kinds.length > 1) return { status: "error", message: "One task covers one kind of issue. Pick an issue first." };

    const claimed = await db.agentFinding.updateManyAndReturn({
      where: { id: { in: ids }, state: "open" },
      data: { state: "sent", teamworkTaskId: null, updatedBy: user.name },
    });
    if (claimed.length === 0) return { status: "error", message: "Those findings are no longer open. Reload to see them." };
    claimed.sort((a, b) => a.url.localeCompare(b.url));
    const claimedIds = claimed.map((row) => row.id);
    const site = process.env.BETTER_AUTH_URL?.trim().replace(/\/$/, "");

    let task: { id: number };
    try {
      task = await createSeoTask(pageFindingTask(type, claimed, site ? `${site}/ai-agents/${ISSUES[type].agent}` : null));
    } catch (error) {
      await db.agentFinding
        .updateMany({ where: { id: { in: claimedIds }, state: "sent", teamworkTaskId: null }, data: { state: "open", updatedBy: null } })
        .catch(() => undefined);
      if (nothingCreated(error)) return { status: "error", message: `Could not add the task: ${(error as Error).message}` };
      return { status: "error", message: "Teamwork did not confirm the task. Check the SEO project in Teamwork for it before sending again." };
    }

    try {
      await db.agentFinding.updateMany({ where: { id: { in: claimedIds }, state: "sent" }, data: { teamworkTaskId: task.id } });
    } catch {
      refresh();
      return { status: "ok", message: "Added to Tasks in Teamwork, but the link to the task could not be saved." };
    }
    refresh();
    return { status: "ok", message: claimed.length === 1 ? "Added to Tasks in Teamwork." : `Added one task for ${claimed.length} pages in Teamwork.` };
  } finally {
    await releaseDb(db);
  }
}

export interface PageKeywords {
  wordCount: number;
  terms: KeywordAnalysis["terms"];
  focus: FocusKeyword | null;
}

/** One page's words and phrases, loaded when someone opens the page in the list. */
export async function getPageKeywords(url: string): Promise<PageKeywords | null> {
  if (!(await getSessionUser()) || typeof url !== "string") return null;
  const db = createDb();
  try {
    const row = await db.sitePage.findUnique({ where: { url }, select: { wordCount: true, terms: true, focus: true } });
    if (!row) return null;
    return { wordCount: row.wordCount, terms: row.terms as unknown as KeywordAnalysis["terms"], focus: row.focus as unknown as FocusKeyword | null };
  } finally {
    await releaseDb(db);
  }
}
