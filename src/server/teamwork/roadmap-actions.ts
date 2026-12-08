"use server";

import { revalidatePath } from "next/cache";
import { requireSessionUser } from "@/server/auth/session";
import { describeError } from "@/server/log";
import { syncRoadmapProject } from "./client";

/** Reads the SEO Roadmap project from Teamwork now, so changes made there show at once. Any signed-in user. */
export async function syncRoadmap(): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireSessionUser();
  try {
    await syncRoadmapProject();
  } catch (error) {
    console.error("Syncing the roadmap from Teamwork failed:", describeError(error));
    return { ok: false, error: "Teamwork could not be read. Try again in a minute." };
  }
  revalidatePath("/roadmap");
  return { ok: true };
}
