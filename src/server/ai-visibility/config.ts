import "server-only";
import { AI_VISIBILITY_SETTING, DEFAULT_AI_VISIBILITY_CONFIG, parseAiVisibilityConfig, type AiVisibilityConfig } from "@/lib/domain/ai-visibility";
import { createDb, releaseDb } from "@/server/db/client";

/** The brand, competitors and buyer questions from Settings › AI visibility, or the starting set until someone saves. */
export async function getAiVisibilityConfig(): Promise<{ config: AiVisibilityConfig; custom: boolean }> {
  const db = createDb();
  try {
    const row = await db.applicationSetting.findUnique({ where: { key: AI_VISIBILITY_SETTING } });
    const saved = row ? parseAiVisibilityConfig(row.value) : null;
    return saved ? { config: saved, custom: true } : { config: DEFAULT_AI_VISIBILITY_CONFIG, custom: false };
  } finally {
    await releaseDb(db);
  }
}

export interface DataForSeoLogin {
  login: string;
  password: string;
}

/** DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD (the API password from the DataForSEO dashboard), or null when either is missing. */
export function getDataForSeoLogin(): DataForSeoLogin | null {
  const login = process.env.DATAFORSEO_LOGIN?.trim();
  const password = process.env.DATAFORSEO_PASSWORD?.trim();
  return login && password ? { login, password } : null;
}
