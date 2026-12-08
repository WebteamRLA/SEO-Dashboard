"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { addQuestion, AI_VISIBILITY_SETTING, parseAiVisibilityConfig, removeQuestion, type AiVisibilityConfig, type QuestionEdit } from "@/lib/domain/ai-visibility";
import { getSessionUser, requireSessionUser } from "@/server/auth/session";
import { createDb, releaseDb } from "@/server/db/client";
import { describeError } from "@/server/log";
import { getAiCheckAccess, getAiVisibilityConfig } from "./config";
import { runAiVisibilityCheck } from "./jobs";

/**
 * Starts the AI visibility check now instead of waiting for Monday. Admins
 * only: every check is billed (through treg, or by DataForSEO directly). It runs after the response (a few
 * minutes), so the page shows it as running and picks up the results.
 */
export async function runAiVisibilityNow(): Promise<{ status: "started" | "error"; message?: string }> {
  const user = await getSessionUser();
  if (user?.role !== "admin") return { status: "error", message: "Only admins can run the AI check." };
  if (!getAiCheckAccess()) return { status: "error", message: "The AI check is not connected yet: TREG_TOKEN is not set." };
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

  if (!(await store(config))) return { ok: false, error: "The settings could not be saved. Try again." };
  return { ok: true, questions: config.questions.length };
}

/** Writes the settings and refreshes the pages that show them. False when the write failed. */
async function store(config: AiVisibilityConfig): Promise<boolean> {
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
    return false;
  } finally {
    await releaseDb(db);
  }
  revalidatePath("/ai-visibility");
  revalidatePath("/settings/ai-visibility");
  return true;
}

export type QuestionActionResult = { ok: true; text: string } | { ok: false; error: string };

/** Applies one change to the saved question list. Admins and managers, as in Settings. */
async function editQuestions(change: (config: AiVisibilityConfig) => QuestionEdit): Promise<QuestionActionResult> {
  const user = await requireSessionUser();
  if (user.role !== "admin" && user.role !== "manager") {
    return { ok: false, error: "Only admins and managers can change the buyer questions." };
  }
  const { config } = await getAiVisibilityConfig();
  const edit = change(config);
  if (!edit.ok) return edit;
  if (!(await store(edit.config))) return { ok: false, error: "The question could not be saved. Try again." };
  return { ok: true, text: edit.question.text };
}

/** Adds a buyer question from the AI visibility page. It is asked from the next check on. */
export async function addAiVisibilityQuestion(text: unknown, topic: unknown): Promise<QuestionActionResult> {
  return editQuestions((config) => addQuestion(config, typeof text === "string" ? text : "", typeof topic === "string" ? topic : ""));
}

/** Removes a buyer question, e.g. one added by mistake before any check asked it. */
export async function removeAiVisibilityQuestion(id: unknown): Promise<QuestionActionResult> {
  return editQuestions((config) => removeQuestion(config, typeof id === "string" ? id : ""));
}
