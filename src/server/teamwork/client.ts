import "server-only";
import { createSwrCache } from "@/server/cache/swr";
import { getTeamworkConfig, type TeamworkConfig } from "./config";
import type { TeamworkTasksResponse } from "./types";

export class TeamworkRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TeamworkRequestError";
  }
}

const TIMEOUT_MS = 20_000;

/**
 * One Teamwork API call. Basic auth: the API key is the username, any password.
 * Errors carry the status only: the body can echo request detail, never the key.
 */
export async function teamworkRequest<T>(
  config: TeamworkConfig,
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
  path: string,
  body?: unknown,
): Promise<T> {
  const auth = Buffer.from(`${config.apiKey}:x`).toString("base64");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(`${config.baseUrl}${path}`, {
      method,
      headers: {
        Authorization: `Basic ${auth}`,
        Accept: "application/json",
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
      cache: "no-store",
    });
    if (!response.ok) {
      throw new TeamworkRequestError(`Teamwork returned ${response.status} for ${method} ${path.split("?")[0]}`);
    }
    const text = await response.text();
    return (text ? JSON.parse(text) : {}) as T;
  } catch (error) {
    if (error instanceof TeamworkRequestError) throw error;
    if (error instanceof Error && error.name === "AbortError") {
      throw new TeamworkRequestError("Teamwork did not respond in time.");
    }
    throw new TeamworkRequestError("Could not reach Teamwork.");
  } finally {
    clearTimeout(timer);
  }
}

function get<T>(config: TeamworkConfig, path: string): Promise<T> {
  return teamworkRequest<T>(config, "GET", path);
}

/**
 * Teamwork answers in a second or more for a full project, so pages never wait
 * on it when they need not: data under a minute old is served as is, and data
 * up to 30 minutes old is served at once while one background request
 * refreshes it. The cache is per server instance, which is all a read needs.
 */
const tasksCache = createSwrCache<{ response: TeamworkTasksResponse; projectName: string }>({
  freshMs: 60_000,
  staleMs: 30 * 60_000,
  failureMs: 30_000,
});

export async function fetchSeoProjectTasks(): Promise<{
  response: TeamworkTasksResponse;
  projectName: string;
}> {
  const config = await getTeamworkConfig();
  return tasksCache(`${config.baseUrl}|${config.projectId}`, async () => {
    const [tasks, project] = await Promise.all([
      get<TeamworkTasksResponse>(
        config,
        `/projects/api/v3/projects/${config.projectId}/tasks.json` +
          "?includeCompletedTasks=true&include=tags,tasklists,users&pageSize=500",
      ),
      get<{ project?: { name?: string } }>(config, `/projects/api/v3/projects/${config.projectId}.json`),
    ]);
    return { response: tasks, projectName: project.project?.name ?? "SEO Project" };
  });
}
