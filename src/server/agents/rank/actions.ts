"use server";

import { revalidatePath } from "next/cache";
import { getSessionUser } from "@/server/auth/session";
import type { ActionResult } from "../broken-links/actions";
import { runRankAgent } from "./run";

/** Runs the Keyword Rank Agent now (admins only). It takes a few seconds, so the click waits for it. */
export async function runRankAgentNow(): Promise<ActionResult> {
  const user = await getSessionUser();
  if (user?.role !== "admin") return { status: "error", message: "Only admins can start the agent." };
  const outcome = await runRankAgent();
  revalidatePath("/ai-agents/search-console");
  if (outcome === "skipped") return { status: "error", message: "The agent is already running." };
  if (outcome === "error") return { status: "error", message: "The run failed. The reason is on this page." };
  return { status: "ok", message: "Rankings updated." };
}
