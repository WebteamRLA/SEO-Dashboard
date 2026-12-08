import "server-only";
import { readTeamworkSetting } from "./connection";

export interface TeamworkConfig {
  baseUrl: string;
  apiKey: string;
  /** The SEO project in Teamwork (Work tracker). */
  projectId: string;
  /** The Pipeline project: leads get a card on its board. */
  pipelineProjectId: string;
  /** The "SEO Roadmap" project: goals (task lists), strategies (tasks) and initiatives (subtasks). */
  roadmapProjectId: string;
}

export class TeamworkConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TeamworkConfigError";
  }
}

/** The RLA SEO project and Courtney's "Pipeline - Business Development" project, for the server settings. */
const DEFAULT_SEO_PROJECT = "719913";
const DEFAULT_PIPELINE_PROJECT = "761381";
/** "SEO Roadmap - RLA". Not chosen on Settings yet: TEAMWORK_ROADMAP_PROJECT_ID overrides it. */
const DEFAULT_ROADMAP_PROJECT = "771078";

const roadmapProject = () => process.env.TEAMWORK_ROADMAP_PROJECT_ID?.trim() || DEFAULT_ROADMAP_PROJECT;

/** The Teamwork site, key and projects in the server settings, or null when they are not set. */
export function serverTeamworkConfig(): TeamworkConfig | null {
  const baseUrl = process.env.TEAMWORK_BASE_URL?.trim().replace(/\/$/, "");
  const apiKey = process.env.TEAMWORK_API_KEY?.trim();
  if (!baseUrl || !apiKey) return null;
  return {
    baseUrl,
    apiKey,
    projectId: process.env.TEAMWORK_SEO_PROJECT_ID?.trim() || DEFAULT_SEO_PROJECT,
    pipelineProjectId: process.env.TEAMWORK_PIPELINE_PROJECT_ID?.trim() || DEFAULT_PIPELINE_PROJECT,
    roadmapProjectId: roadmapProject(),
  };
}

/**
 * Teamwork's site, key and projects: the site an admin connected on
 * Settings › Integrations, otherwise the server settings. Throws a clear,
 * secret-free error when Teamwork is not connected.
 */
export async function getTeamworkConfig(): Promise<TeamworkConfig> {
  const saved = await readTeamworkSetting();
  if (saved?.mode === "off") {
    throw new TeamworkConfigError("Teamwork was disconnected. An admin can connect it again in Settings › Integrations.");
  }
  if (saved?.mode === "account") {
    if (!saved.seoProjectId || !saved.pipelineProjectId) {
      throw new TeamworkConfigError("Teamwork is connected, but its projects are not chosen yet. An admin can choose them in Settings › Integrations.");
    }
    return {
      baseUrl: saved.baseUrl,
      apiKey: saved.apiKey,
      projectId: saved.seoProjectId,
      pipelineProjectId: saved.pipelineProjectId,
      roadmapProjectId: roadmapProject(),
    };
  }
  const server = serverTeamworkConfig();
  if (!server) {
    throw new TeamworkConfigError("Teamwork is not configured. Set TEAMWORK_BASE_URL and TEAMWORK_API_KEY in .dev.vars.");
  }
  return server;
}
