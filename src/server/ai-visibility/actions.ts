"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { AI_VISIBILITY_SETTING, parseAiVisibilityConfig } from "@/lib/domain/ai-visibility";
import { getSessionUser, requireSessionUser } from "@/server/auth/session";
import { createDb, releaseDb } from "@/server/db/client";
import { describeError } from "@/server/log";
import { getDataForSeoLogin } from "./config";
import { runAiVisibilityCheck } from "./jobs";

/**
 * Starts the AI visibility check now instead of waiting for Monday. Admins
 * only: every check is billed by DataForSEO. It runs after the response (a few
 * minutes), so the page shows it as running and picks up the results.
 */
export async function runAiVisibilityNow(): Promise<{ status: "started" | "error"; message?: string }> {
  const user = await getSessionUser();
  if (user?.role !== "admin") return { status: "error", message: "Only admins can run the AI check." };
  if (!getDataForSeoLogin()) return { status: "error", message: "DataForSEO is not connected yet." };
  after(() => runAiVisibilityCheck());
  return { status: "started" };
}

export type SaveAiVisibilityResult = { ok: true; questions: number } | { ok: false; error: string };

/** Saves the brand, competitors and buyer questions. Admins and managers. Past checks keep the questions they asked. */
export async function saveAiVisibilitySettings(value: unknown): Promise<SaveAiVisibilityResult> {
  const user = await requireSessionUser();
  if (user.role !== "admin" && user.role !== "manager") {
    return { ok: false, error: "Only admins and managers can change the AI visibility settings." };
  }
  const config = parseAiVisibilityConfig(value);
  if (!config) return { ok: false, error: "The company name is required." };
  if (config.questions.length === 0) return { ok: false, error: "Add at least one buyer question." };

  const db = createDb();
  try {
    const stored = JSON.parse(JSON.stringify(config)) as object;
    await db.applicationSetting.upsert({
      where: { key: AI_VISIBILITY_SETTING },
      create: { key: AI_VISIBILITY_SETTING, value: stored },
      update: { value: stored },
    });
  } catch (error) {
    console.error("Saving AI visibility settings failed:", describeError(error));
    return { ok: false, error: "The settings could not be saved. Try again." };
  } finally {
    await releaseDb(db);
  }
  revalidatePath("/ai-visibility");
  revalidatePath("/settings/ai-visibility");
  return { ok: true, questions: config.questions.length };
}
