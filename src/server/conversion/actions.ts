"use server";

import { revalidatePath } from "next/cache";
import { KEY_EVENTS_SETTING, parseKeyEvents } from "@/lib/domain/key-events";
import { requireSessionUser } from "@/server/auth/session";
import { createDb, releaseDb } from "@/server/db/client";
import { describeError } from "@/server/log";

export type SaveKeyEventsResult = { ok: true } | { ok: false; error: string };

/**
 * Saves which GA4 events count as key events on the Conversion page. Admins
 * and managers only. GA4 itself is not changed.
 */
export async function saveKeyEvents(names: unknown): Promise<SaveKeyEventsResult> {
  const user = await requireSessionUser();
  if (user.role !== "admin" && user.role !== "manager") {
    return { ok: false, error: "Only admins and managers can choose key events." };
  }
  const chosen = parseKeyEvents(names);
  if (chosen === null) return { ok: false, error: "That list of events could not be read." };

  const db = createDb();
  try {
    await db.applicationSetting.upsert({
      where: { key: KEY_EVENTS_SETTING },
      create: { key: KEY_EVENTS_SETTING, value: chosen },
      update: { value: chosen },
    });
  } catch (error) {
    console.error("Saving key events failed:", describeError(error));
    return { ok: false, error: "The key events could not be saved. Try again." };
  } finally {
    await releaseDb(db);
  }
  revalidatePath("/", "layout");
  return { ok: true };
}
