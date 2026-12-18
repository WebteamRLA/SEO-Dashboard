import "server-only";
import type { TeamworkStage } from "@/lib/domain/teamwork-lead-card";
import { createSwrCache } from "@/server/cache/swr";
import { getTeamworkConfig, type TeamworkConfig } from "./config";
import type { RoadmapTask, RoadmapTasklist, TeamworkTags } from "./roadmap-map";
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
interface SeoProjectTasks {
  response: TeamworkTasksResponse;
  projectName: string;
}

const tasksCache = createSwrCache<SeoProjectTasks>({
  freshMs: 60_000,
  staleMs: 30 * 60_000,
  failureMs: 30_000,
});

async function seoTasksSource() {
  const config = await getTeamworkConfig();
  const key = `${config.baseUrl}|${config.projectId}`;
  const load = async (): Promise<SeoProjectTasks> => {
    const [tasks, project] = await Promise.all([
      get<TeamworkTasksResponse>(
        config,
        `/projects/api/v3/projects/${config.projectId}/tasks.json` +
          "?includeCompletedTasks=true&include=tags,tasklists,users&pageSize=500",
      ),
      get<{ project?: { name?: string } }>(config, `/projects/api/v3/projects/${config.projectId}.json`),
    ]);
    return { response: tasks, projectName: project.project?.name ?? "SEO Project" };
  };
  return { key, load };
}

export async function fetchSeoProjectTasks(): Promise<SeoProjectTasks> {
  const { key, load } = await seoTasksSource();
  return tasksCache(key, load);
}

export interface RoadmapProject {
  tasklists: RoadmapTasklist[];
  tasks: RoadmapTask[];
  tags: TeamworkTags;
  /** The board's columns, which are the strategies' statuses. Empty when the project has no board. */
  stages: TeamworkStage[];
  projectName: string;
  projectUrl: string;
  baseUrl: string;
}

/** Same caching as the SEO tasks: the roadmap changes a few times a week at most. */
const roadmapCache = createSwrCache<RoadmapProject>({ freshMs: 60_000, staleMs: 30 * 60_000, failureMs: 30_000 });

async function roadmapSource() {
  const config = await getTeamworkConfig();
  const id = config.roadmapProjectId;
  const key = `${config.baseUrl}|roadmap|${id}`;
  const load = async (): Promise<RoadmapProject> => {
    const [lists, tasks, project] = await Promise.all([
      get<{ tasklists?: RoadmapTasklist[] }>(config, `/projects/api/v3/projects/${id}/tasklists.json?pageSize=200`),
      get<{ tasks?: RoadmapTask[]; included?: { tags?: TeamworkTags; workflows?: Record<string, { id: number }> } }>(
        config,
        `/projects/api/v3/projects/${id}/tasks.json?includeCompletedTasks=true&include=tags,workflows&pageSize=500`,
      ),
      get<{ project?: { name?: string } }>(config, `/projects/api/v3/projects/${id}.json`),
    ]);
    const workflowId = Object.values(tasks.included?.workflows ?? {})[0]?.id;
    const board = workflowId
      ? await get<{ stages?: TeamworkStage[] }>(config, `/projects/api/v3/workflows/${workflowId}/stages.json?pageSize=100`)
      : {};
    return {
      tasklists: lists.tasklists ?? [],
      tasks: tasks.tasks ?? [],
      tags: tasks.included?.tags ?? {},
      stages: board.stages ?? [],
      projectName: project.project?.name ?? "SEO Roadmap",
      projectUrl: `${config.baseUrl}/app/projects/${id}/tasks/list`,
      baseUrl: config.baseUrl,
    };
  };
  return { key, load };
}

/** The "SEO Roadmap" project's task lists (goals) and tasks (strategies), with their subtasks. */
export async function fetchRoadmapProject(): Promise<RoadmapProject> {
  const { key, load } = await roadmapSource();
  return roadmapCache(key, load);
}

/**
 * Reads the roadmap project, and the SEO project whose tagged tasks it lists,
 * from Teamwork now, whatever the cached copies' age (the "Sync" button).
 */
export async function syncRoadmapProject(): Promise<void> {
  const [roadmap, seoTasks] = await Promise.all([roadmapSource(), seoTasksSource()]);
  await Promise.all([roadmapCache.refresh(roadmap.key, roadmap.load), tasksCache.refresh(seoTasks.key, seoTasks.load)]);
}

/** When the roadmap was last read from Teamwork (the older of its two projects), or null before the first read. */
export async function roadmapSyncedAt(): Promise<number | null> {
  const [roadmap, seoTasks] = await Promise.all([roadmapSource(), seoTasksSource()]);
  const times = [roadmapCache.loadedAt(roadmap.key), tasksCache.loadedAt(seoTasks.key)].filter((time) => time !== null);
  return times.length > 0 ? Math.min(...times) : null;
}
