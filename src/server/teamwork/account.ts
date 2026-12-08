import "server-only";
import { parseTeamworkProjects, teamworkPersonName, type TeamworkProject } from "@/lib/domain/teamwork-site";
import { teamworkRequest, TeamworkRequestError } from "./client";
import type { TeamworkConfig } from "./config";

/** Thrown when Teamwork refuses the site and key an admin entered, with words to show them. */
export class TeamworkAccountError extends Error {}

const asConfig = (baseUrl: string, apiKey: string): TeamworkConfig => ({ baseUrl, apiKey, projectId: "", pipelineProjectId: "", roadmapProjectId: "" });

function explain(error: unknown): never {
  const status = error instanceof TeamworkRequestError ? Number(/returned (\d+)/.exec(error.message)?.[1]) : NaN;
  if (status === 401 || status === 403) throw new TeamworkAccountError("Teamwork did not accept this API key for that site.");
  if (status === 404) throw new TeamworkAccountError("That address does not look like a Teamwork site. Check the address.");
  throw new TeamworkAccountError(error instanceof Error ? error.message : "Teamwork could not be reached.");
}

/** Every project the key can see, up to 2,500. */
async function listProjects(config: TeamworkConfig): Promise<TeamworkProject[]> {
  const pages: unknown[] = [];
  for (let page = 1; page <= 5; page += 1) {
    const json = await teamworkRequest<{ projects?: unknown[]; meta?: { page?: { hasMore?: boolean } } }>(
      config,
      "GET",
      `/projects/api/v3/projects.json?pageSize=500&page=${page}&orderBy=name`,
    );
    pages.push(json);
    if (!json.meta?.page?.hasMore) break;
  }
  return parseTeamworkProjects(pages);
}

/**
 * Checks a Teamwork site and API key before they are saved: whose key it is
 * and which projects it can see. Throws TeamworkAccountError with a reason.
 */
export async function checkTeamworkAccount(baseUrl: string, apiKey: string): Promise<{ person: string | null; projects: TeamworkProject[] }> {
  const config = asConfig(baseUrl, apiKey);
  try {
    const [me, projects] = await Promise.all([teamworkRequest<unknown>(config, "GET", "/projects/api/v3/me.json"), listProjects(config)]);
    return { person: teamworkPersonName(me), projects };
  } catch (error) {
    explain(error);
  }
}

/** The projects of an already-saved site and key. */
export async function teamworkProjects(baseUrl: string, apiKey: string): Promise<TeamworkProject[]> {
  try {
    return await listProjects(asConfig(baseUrl, apiKey));
  } catch (error) {
    explain(error);
  }
}
