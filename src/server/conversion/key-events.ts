import "server-only";
import { KEY_EVENTS_SETTING, parseKeyEvents } from "@/lib/domain/key-events";
import { createDb, releaseDb } from "@/server/db/client";

/** The key events chosen in Settings › Conversion, or null when nobody has chosen yet. */
export async function getSavedKeyEvents(): Promise<string[] | null> {
  const db = createDb();
  try {
    const row = await db.applicationSetting.findUnique({ where: { key: KEY_EVENTS_SETTING } });
    return row ? parseKeyEvents(row.value) : null;
  } finally {
    await releaseDb(db);
  }
}
