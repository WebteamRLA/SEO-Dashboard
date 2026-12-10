import "server-only";
import { AI_VISIBILITY_SETTING, DEFAULT_AI_VISIBILITY_CONFIG, parseAiVisibilityConfig, type AiVisibilityConfig } from "@/lib/domain/ai-visibility";
import { createDb, releaseDb } from "@/server/db/client";

/** The brand, competitors and buyer questions from Settings › AI visibility, or the starting set until someone saves. */
export async function getAiVisibilityConfig(): Promise<{ config: AiVisibilityConfig; custom: boolean }> {
  const db = createDb();
  try {
    const row = await db.applicationSetting.findUnique({ where: { key: AI_VISIBILITY_SETTING } });
    const saved = row ? parseAiVisibilityConfig(row.value) : null;
    if (!saved) return { config: DEFAULT_AI_VISIBILITY_CONFIG, custom: false };
    // A list saved before each question had its own AI tool cannot be read: ask the starting questions.
    const questions = saved.questions.length > 0 ? saved.questions : DEFAULT_AI_VISIBILITY_CONFIG.questions;
    return { config: { ...saved, questions }, custom: true };
  } finally {
    await releaseDb(db);
  }
}

/**
 * How the weekly check reaches DataForSEO:
 * - treg: through the treg.to gateway on its DataForSEO account, billed per call to the treg balance (TREG_TOKEN).
 * - dataforseo: straight to DataForSEO with the team's own API login (DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD).
 * treg wins when both are set.
 */
export type AiCheckAccess =
  | { via: "treg"; token: string; /** Only for a personal sign-in token that is in several treg teams. */ org: string | null }
  | { via: "dataforseo"; login: string; password: string };

/** The way to ask the AI tools, or null when neither TREG_TOKEN nor the DataForSEO login is set. */
export function getAiCheckAccess(): AiCheckAccess | null {
  const token = process.env.TREG_TOKEN?.trim();
  if (token) return { via: "treg", token, org: process.env.TREG_ORG?.trim() || null };
  const login = process.env.DATAFORSEO_LOGIN?.trim();
  const password = process.env.DATAFORSEO_PASSWORD?.trim();
  return login && password ? { via: "dataforseo", login, password } : null;
}
