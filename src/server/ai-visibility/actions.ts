"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import {
  addCompetitor,
  AI_VISIBILITY_SETTING,
  buildQuestionPrompt,
  parseAiVisibilityConfig,
  parseGeneratedQuestions,
  removeCompetitor,
  setGeneratedQuestions,
  setQuestion,
  type AiVisibilityConfig,
  type DraftKeyword,
} from "@/lib/domain/ai-visibility";
import { addDays } from "@/lib/date-range";
import { instantDay } from "@/lib/format";
import { getSessionUser, requireSessionUser } from "@/server/auth/session";
import { createDb, releaseDb } from "@/server/db/client";
import { fetchSearchBreakdown } from "@/server/google/client";
import { reportWindow } from "@/server/google/reports";
import { describeError } from "@/server/log";
import { getAiCheckAccess, getAiVisibilityConfig } from "./config";
import { DataForSeoError } from "./dataforseo";
import { askForDraft, runAiVisibilityCheck } from "./jobs";

/**
 * Starts the AI visibility check now instead of waiting for Monday. Admins
 * only: every check is billed (through treg, or by DataForSEO directly). It runs after the response (up to
 * two minutes), so the page shows it as running and picks up the results.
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

/** Changes the one question an AI tool is asked, from the AI visibility page. Admins and managers, as in Settings. Asked from the next check on. */
export async function setAiVisibilityQuestion(tool: unknown, text: unknown): Promise<QuestionActionResult> {
  const user = await requireSessionUser();
  if (user.role !== "admin" && user.role !== "manager") {
    return { ok: false, error: "Only admins and managers can change the buyer questions." };
  }
  const { config } = await getAiVisibilityConfig();
  const edit = setQuestion(config, typeof tool === "string" ? tool : "", typeof text === "string" ? text : "");
  if (!edit.ok) return edit;
  if (!(await store(edit.config))) return { ok: false, error: "The question could not be saved. Try again." };
  return { ok: true, text: edit.question.text };
}

export type CompetitorActionResult = { ok: true; name: string } | { ok: false; error: string };

/** Adds a competitor from the AI visibility page. Admins and managers, as in Settings. Answers are read for it from the next check on. */
export async function addAiVisibilityCompetitor(name: unknown, domain: unknown): Promise<CompetitorActionResult> {
  const user = await requireSessionUser();
  if (user.role !== "admin" && user.role !== "manager") {
    return { ok: false, error: "Only admins and managers can change the competitors." };
  }
  const { config } = await getAiVisibilityConfig();
  const edit = addCompetitor(config, typeof name === "string" ? name : "", typeof domain === "string" ? domain : "");
  if (!edit.ok) return edit;
  if (!(await store(edit.config))) return { ok: false, error: "The competitor could not be saved. Try again." };
  return { ok: true, name: edit.competitor.name };
}

/** Takes a competitor off the list, from the AI visibility page. Admins and managers, as in Settings. Checks already stored keep it. */
export async function removeAiVisibilityCompetitor(name: unknown): Promise<CompetitorActionResult> {
  const user = await requireSessionUser();
  if (user.role !== "admin" && user.role !== "manager") {
    return { ok: false, error: "Only admins and managers can change the competitors." };
  }
  const { config } = await getAiVisibilityConfig();
  const edit = removeCompetitor(config, typeof name === "string" ? name : "");
  if (!edit.ok) return edit;
  if (!(await store(edit.config))) return { ok: false, error: "The competitor could not be removed. Try again." };
  return { ok: true, name: edit.competitor.name };
}

export type GenerateQuestionsResult = { ok: true; questions: string[] } | { ok: false; error: string };

/** Search Console queries are only worth drafting from once there are a few. */
const MIN_DRAFT_KEYWORDS = 3;
/** The window the draft reads: the last 30 complete days. */
const DRAFT_DAYS = 30;

/**
 * Drafts the buyer questions from the last 30 days of Search Console queries
 * and saves them, one per AI tool. Admins and managers, as in Settings. One AI
 * call is billed; no visibility check is run, so nothing is asked of the five
 * tools until someone runs a check.
 */
export async function generateAiVisibilityQuestions(): Promise<GenerateQuestionsResult> {
  const user = await requireSessionUser();
  if (user.role !== "admin" && user.role !== "manager") {
    return { ok: false, error: "Only admins and managers can change the buyer questions." };
  }
  const access = getAiCheckAccess();
  if (!access) return { ok: false, error: "The AI check is not connected yet: TREG_TOKEN is not set." };

  const today = instantDay(new Date().toISOString());
  const window = reportWindow({ from: addDays(today, -DRAFT_DAYS), to: addDays(today, -1) }, today);
  if (!window) return { ok: false, error: "There is no finished day of Search Console data to read yet." };

  let keywords: DraftKeyword[];
  try {
    const breakdown = await fetchSearchBreakdown(window);
    keywords = breakdown.keywords.map((row) => ({ query: row.query, clicks: row.clicks, impressions: row.impressions }));
  } catch (error) {
    console.error("Reading Search Console for the question draft failed:", describeError(error));
    return { ok: false, error: "Search Console could not be read. Check the connection in Settings › Integrations." };
  }
  if (keywords.length < MIN_DRAFT_KEYWORDS) {
    return { ok: false, error: `Search Console has only ${keywords.length} queries for the last ${DRAFT_DAYS} days: too few to draft from.` };
  }

  const { config } = await getAiVisibilityConfig();
  let reply: string;
  try {
    reply = (await askForDraft(access, buildQuestionPrompt(keywords, config.brand))).reply;
  } catch (error) {
    // DataForSeoError carries a reason written for the reader (“out of credit”, “check TREG_TOKEN”);
    // anything else is a bug, whose message is not fit to show.
    console.error("Drafting the buyer questions failed:", describeError(error));
    return { ok: false, error: error instanceof DataForSeoError ? error.message : "The questions could not be written. Try again." };
  }

  const edit = setGeneratedQuestions(config, parseGeneratedQuestions(reply));
  if (!edit.ok) return edit;
  if (!(await store(edit.config))) return { ok: false, error: "The questions could not be saved. Try again." };
  return { ok: true, questions: edit.questions.map((question) => question.text) };
}
