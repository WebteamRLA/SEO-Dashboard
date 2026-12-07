"use server";

import { revalidatePath } from "next/cache";
import { normalizeTeamworkSite, type TeamworkProject } from "@/lib/domain/teamwork-site";
import { requireSessionUser } from "@/server/auth/session";
import { describeError } from "@/server/log";
import { checkTeamworkAccount, TeamworkAccountError, teamworkProjects } from "./account";
import { serverTeamworkConfig } from "./config";
import {
  chooseTeamworkProjects,
  disconnectTeamwork,
  getTeamworkConnection,
  readTeamworkSetting,
  revertTeamworkToServerSettings,
  saveTeamworkAccount,
} from "./connection";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

async function requireAdmin(): Promise<{ name: string } | null> {
  const user = await requireSessionUser();
  return user.role === "admin" ? user : null;
}

/** The project shown before, when the new account can see it. */
function keep(projects: TeamworkProject[], id: string | null | undefined): TeamworkProject | null {
  return (id && projects.find((project) => project.id === id)) || null;
}

/**
 * Connects a Teamwork site with an API key. Both are checked with Teamwork
 * first; nothing is saved unless Teamwork accepts them. The SEO and Pipeline
 * projects stay chosen when the account can see the ones used before.
 */
export async function connectTeamwork(site: unknown, apiKey: unknown): Promise<Result<{ needsProjects: boolean }>> {
  const admin = await requireAdmin();
  if (!admin) return { ok: false, error: "Only admins can connect Teamwork." };
  const baseUrl = typeof site === "string" ? normalizeTeamworkSite(site) : null;
  if (!baseUrl) return { ok: false, error: "Enter your Teamwork address, e.g. yourcompany.teamwork.com." };
  const key = typeof apiKey === "string" ? apiKey.trim() : "";
  if (!key || key.length > 200 || /\s/.test(key)) return { ok: false, error: "Paste the API key from Teamwork." };

  try {
    const { person, projects } = await checkTeamworkAccount(baseUrl, key);
    const current = await getTeamworkConnection().catch(() => null);
    const server = serverTeamworkConfig();
    const before = current?.mode === "account" ? current : null;
    const seoProject = keep(projects, before?.seoProject?.id ?? server?.projectId);
    const pipelineProject = keep(projects, before?.pipelineProject?.id ?? server?.pipelineProjectId);
    await saveTeamworkAccount({ baseUrl, apiKey: key, person, seoProject, pipelineProject, connectedBy: admin.name });
    revalidatePath("/", "layout");
    return { ok: true, needsProjects: !seoProject || !pipelineProject };
  } catch (error) {
    if (error instanceof TeamworkAccountError) return { ok: false, error: error.message };
    console.error("Connecting Teamwork failed:", describeError(error));
    return { ok: false, error: "Teamwork could not be connected. Try again." };
  }
}

/** Picks the SEO project (Work tracker) and the Pipeline project (Leads board) from the connected site's projects. */
export async function chooseTeamworkProjectsAction(seoId: unknown, pipelineId: unknown): Promise<Result> {
  const admin = await requireAdmin();
  if (!admin) return { ok: false, error: "Only admins can change Teamwork." };
  try {
    const saved = await readTeamworkSetting();
    if (saved?.mode !== "account") return { ok: false, error: "Connect a Teamwork site first." };
    const projects = await teamworkProjects(saved.baseUrl, saved.apiKey);
    const seo = projects.find((project) => project.id === seoId);
    const pipeline = projects.find((project) => project.id === pipelineId);
    if (!seo || !pipeline) return { ok: false, error: "Choose both projects from the list." };
    await chooseTeamworkProjects(seo, pipeline);
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (error) {
    if (error instanceof TeamworkAccountError) return { ok: false, error: error.message };
    console.error("Choosing the Teamwork projects failed:", describeError(error));
    return { ok: false, error: "The projects could not be saved. Try again." };
  }
}

/** Disconnects Teamwork: the Work tracker and Teamwork's Pipeline cards stop until it is connected again. */
export async function disconnectTeamworkAction(): Promise<Result> {
  const admin = await requireAdmin();
  if (!admin) return { ok: false, error: "Only admins can disconnect Teamwork." };
  try {
    await disconnectTeamwork(admin.name);
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (error) {
    console.error("Disconnecting Teamwork failed:", describeError(error));
    return { ok: false, error: "Teamwork could not be disconnected. Try again." };
  }
}

/** Goes back to the Teamwork site and key in the server settings. */
export async function switchTeamworkToServer(): Promise<Result> {
  const admin = await requireAdmin();
  if (!admin) return { ok: false, error: "Only admins can change Teamwork." };
  if (!serverTeamworkConfig()) return { ok: false, error: "The server settings have no Teamwork site and key." };
  try {
    await revertTeamworkToServerSettings();
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (error) {
    console.error("Switching Teamwork to the server settings failed:", describeError(error));
    return { ok: false, error: "Teamwork could not be switched. Try again." };
  }
}
