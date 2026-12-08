import "server-only";
import type { TeamworkConnectionView, TeamworkProject } from "@/lib/domain/teamwork-site";
import { requireSessionUser } from "@/server/auth/session";
import { describeError } from "@/server/log";
import { TeamworkAccountError, teamworkProjects } from "@/server/teamwork/account";
import { serverTeamworkConfig } from "@/server/teamwork/config";
import { getTeamworkConnection, readTeamworkSetting } from "@/server/teamwork/connection";

export interface TeamworkSettings {
  canManage: boolean;
  /** The site and projects in the server settings, when they are set. Never the key. */
  server: { baseUrl: string; seoProjectId: string; pipelineProjectId: string } | null;
  /** What was set on the dashboard; null when the server settings apply. */
  connection: TeamworkConnectionView | null;
  /** The connected site's projects, for choosing the SEO and Pipeline projects. */
  projects: { status: "ok"; list: TeamworkProject[] } | { status: "error"; message: string } | null;
}

/** Settings › Integrations › Teamwork: how Teamwork is connected and, for a key saved here, its projects. */
export async function getTeamworkSettings(): Promise<TeamworkSettings> {
  const user = await requireSessionUser();
  const canManage = user.role === "admin";
  const connection = await getTeamworkConnection();
  const config = serverTeamworkConfig();
  let projects: TeamworkSettings["projects"] = null;
  if (canManage && connection?.mode === "account") {
    try {
      const saved = await readTeamworkSetting();
      projects = saved?.mode === "account" ? { status: "ok", list: await teamworkProjects(saved.baseUrl, saved.apiKey) } : null;
    } catch (error) {
      if (!(error instanceof TeamworkAccountError)) console.error("Listing the Teamwork projects failed:", describeError(error));
      projects = { status: "error", message: error instanceof TeamworkAccountError ? error.message : "Teamwork's project list could not be loaded." };
    }
  }
  return {
    canManage,
    server: config ? { baseUrl: config.baseUrl, seoProjectId: config.projectId, pipelineProjectId: config.pipelineProjectId } : null,
    connection,
    projects,
  };
}
