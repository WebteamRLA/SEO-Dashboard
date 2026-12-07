"use server";

import { revalidatePath } from "next/cache";
import { requireSessionUser } from "@/server/auth/session";
import { describeError } from "@/server/log";
import { forgetQuickBooksData } from "./client";
import { deleteConnection } from "./connection";

/** Disconnects QuickBooks: forgets the tokens and revokes them at Intuit. Admins only. */
export async function disconnectQuickBooks(): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await requireSessionUser();
  if (user.role !== "admin") return { ok: false, error: "Only admins can disconnect QuickBooks." };
  try {
    await deleteConnection();
  } catch (error) {
    console.error("Disconnecting QuickBooks failed:", describeError(error));
    return { ok: false, error: "QuickBooks could not be disconnected. Try again." };
  }
  forgetQuickBooksData();
  revalidatePath("/", "layout");
  return { ok: true };
}
