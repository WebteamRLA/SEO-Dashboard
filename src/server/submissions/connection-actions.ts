"use server";

import { revalidatePath } from "next/cache";
import { requireSessionUser } from "@/server/auth/session";
import { describeError } from "@/server/log";
import { cleanFormName } from "@/lib/domain/website-forms";
import { createFormsSecret, disconnectForms, revealFormsSecret, revertFormsToServerSettings } from "./connection";
import { setLeadForm } from "./lead-forms";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

async function requireAdmin(): Promise<{ name: string } | null> {
  const user = await requireSessionUser();
  return user.role === "admin" ? user : null;
}

/** Creates a new webhook secret. The old one stops working at once. */
export async function createFormsSecretAction(): Promise<Result<{ secret: string }>> {
  const admin = await requireAdmin();
  if (!admin) return { ok: false, error: "Only admins can change the website forms." };
  try {
    const secret = await createFormsSecret(admin.name);
    revalidatePath("/", "layout");
    return { ok: true, secret };
  } catch (error) {
    console.error("Creating a form webhook secret failed:", describeError(error));
    return { ok: false, error: "A new secret could not be created. Try again." };
  }
}

/** The secret created on the dashboard, to paste into another form's webhook. Never the server setting's. */
export async function revealFormsSecretAction(): Promise<Result<{ secret: string }>> {
  const admin = await requireAdmin();
  if (!admin) return { ok: false, error: "Only admins can see the webhook secret." };
  try {
    const secret = await revealFormsSecret();
    return secret ? { ok: true, secret } : { ok: false, error: "No secret was created on the dashboard." };
  } catch (error) {
    console.error("Reading the form webhook secret failed:", describeError(error));
    return { ok: false, error: "The secret could not be read. Create a new one." };
  }
}

/** Refuses website forms until an admin connects them again. */
export async function disconnectFormsAction(): Promise<Result> {
  const admin = await requireAdmin();
  if (!admin) return { ok: false, error: "Only admins can disconnect the website forms." };
  try {
    await disconnectForms(admin.name);
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (error) {
    console.error("Disconnecting the website forms failed:", describeError(error));
    return { ok: false, error: "The website forms could not be disconnected. Try again." };
  }
}

/** Goes back to FLUENT_FORMS_WEBHOOK_SECRET in the server settings. */
export async function switchFormsToServer(): Promise<Result> {
  const admin = await requireAdmin();
  if (!admin) return { ok: false, error: "Only admins can change the website forms." };
  if (!process.env.FLUENT_FORMS_WEBHOOK_SECRET?.trim()) return { ok: false, error: "The server settings have no webhook secret." };
  try {
    await revertFormsToServerSettings();
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (error) {
    console.error("Switching the website forms to the server settings failed:", describeError(error));
    return { ok: false, error: "The website forms could not be switched. Try again." };
  }
}

/**
 * Marks a form as a lead form, or stops treating it as one. From then on its
 * new entries go straight to Leads › First Contact with a Teamwork card; entries
 * already received stay as they are.
 */
export async function setLeadFormAction(name: unknown, on: unknown): Promise<Result> {
  const admin = await requireAdmin();
  if (!admin) return { ok: false, error: "Only admins can choose the lead forms." };
  const formName = cleanFormName(name);
  if (!formName || typeof on !== "boolean") return { ok: false, error: "Type the form's name as it shows on Submissions." };
  try {
    await setLeadForm(formName, on, admin.name);
    revalidatePath("/settings/integrations/website-forms");
    return { ok: true };
  } catch (error) {
    console.error("Saving the lead forms failed:", describeError(error));
    return { ok: false, error: "The lead forms could not be saved. Try again." };
  }
}
