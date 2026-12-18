"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/server/auth/session";
import { createDb, releaseDb } from "@/server/db/client";
import { createSeoTask, nothingCreated } from "@/server/teamwork/seo-tasks";
import { runBrokenLinkAgent } from "./run";
import { brokenLinkTask } from "./task-text";
import type { LinkKind } from "./types";

/**
 * What the team does with the Broken Link Agent's findings. Admins and
 * managers review findings; only admins start a run by hand (a run takes a
 * few minutes of the site's and the server's time).
 */

export type ActionResult = { status: "ok"; message?: string } | { status: "error"; message: string };

const PAGE = "/ai-agents/broken-link";
const idSchema = z.string().uuid();

async function reviewer() {
  const user = await getSessionUser();
  return user && (user.role === "admin" || user.role === "manager") ? user : null;
}

export async function runBrokenLinkAgentNow(): Promise<ActionResult> {
  const user = await getSessionUser();
  if (user?.role !== "admin") return { status: "error", message: "Only admins can start the agent." };
  after(() => runBrokenLinkAgent());
  return { status: "ok" };
}

type Change = "dismiss" | "fixed" | "reopen";

const CHANGE: Record<Change, { from: string[]; data: (name: string) => object; done: string }> = {
  dismiss: { from: ["open", "sent"], data: (name) => ({ state: "dismissed", resolvedAt: new Date(), updatedBy: name }), done: "Dismissed." },
  fixed: { from: ["open", "sent"], data: (name) => ({ state: "fixed", resolvedAt: new Date(), updatedBy: name }), done: "Marked as fixed." },
  // An old Teamwork task belongs to the earlier break; a reopened finding gets a new one.
  reopen: {
    from: ["dismissed", "fixed"],
    data: (name) => ({ state: "open", resolvedAt: null, updatedBy: name, teamworkTaskId: null }),
    done: "Moved back to open.",
  },
};

async function change(id: string, kind: Change): Promise<ActionResult> {
  const user = await reviewer();
  if (!user) return { status: "error", message: "Only admins and managers can review findings." };
  if (!idSchema.safeParse(id).success) return { status: "error", message: "That finding was not found." };
  const rule = CHANGE[kind];
  const db = createDb();
  try {
    const { count } = await db.brokenLink.updateMany({ where: { id, state: { in: rule.from } }, data: rule.data(user.name) });
    if (count === 0) return { status: "error", message: "That finding changed in the meantime. Reload to see it." };
  } finally {
    await releaseDb(db);
  }
  revalidatePath(PAGE);
  return { status: "ok", message: rule.done };
}

export async function dismissBrokenLink(id: string): Promise<ActionResult> {
  return change(id, "dismiss");
}

export async function markBrokenLinkFixed(id: string): Promise<ActionResult> {
  return change(id, "fixed");
}

export async function reopenBrokenLink(id: string): Promise<ActionResult> {
  return change(id, "reopen");
}

/**
 * Adds a task for the finding to the SEO project in Teamwork and marks it
 * "sent". The finding is claimed first, so two quick clicks make one task. If
 * Teamwork fails, the claim is undone, unless the finding changed meanwhile.
 * When Teamwork's answer was lost (timeout, server error) the task may exist,
 * so the message says to look before sending again.
 */
export async function sendBrokenLinkToTasks(id: string): Promise<ActionResult> {
  const user = await reviewer();
  if (!user) return { status: "error", message: "Only admins and managers can send findings to Tasks." };
  if (!idSchema.safeParse(id).success) return { status: "error", message: "That finding was not found." };

  const db = createDb();
  try {
    const claimed = await db.brokenLink.updateMany({ where: { id, state: "open" }, data: { state: "sent", teamworkTaskId: null, updatedBy: user.name } });
    if (claimed.count === 0) return { status: "error", message: "That finding is no longer open. Reload to see it." };
    const finding = await db.brokenLink.findUniqueOrThrow({ where: { id } });
    const site = process.env.BETTER_AUTH_URL?.trim().replace(/\/$/, "");

    let task: { id: number };
    try {
      task = await createSeoTask(
        brokenLinkTask(
          { ...finding, kind: (finding.kind === "internal" ? "internal" : "external") as LinkKind },
          site ? `${site}${PAGE}` : null,
        ),
      );
    } catch (error) {
      await db.brokenLink
        .updateMany({ where: { id, state: "sent", teamworkTaskId: null }, data: { state: "open", updatedBy: null } })
        .catch(() => undefined);
      if (nothingCreated(error)) return { status: "error", message: `Could not add the task: ${(error as Error).message}` };
      return {
        status: "error",
        message: "Teamwork did not confirm the task. Check the SEO project in Teamwork for it before sending again.",
      };
    }

    try {
      await db.brokenLink.update({ where: { id }, data: { teamworkTaskId: task.id } });
    } catch {
      // The task exists; only the link to it was not saved. The finding stays "sent".
      revalidatePath(PAGE);
      return { status: "ok", message: "Added to Tasks in Teamwork, but the link to the task could not be saved." };
    }
  } finally {
    await releaseDb(db);
  }
  revalidatePath(PAGE);
  return { status: "ok", message: "Added to Tasks in Teamwork." };
}
