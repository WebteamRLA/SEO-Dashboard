import "server-only";
import { requireSessionUser } from "@/server/auth/session";
import { fetchRoadmapProject, roadmapSyncedAt } from "@/server/teamwork/client";
import { mapRoadmap } from "@/server/teamwork/roadmap-map";
import type { Strategy } from "@/lib/types";

export interface Roadmap {
  strategies: Strategy[];
  /** "SEO Roadmap - RLA". */
  projectName: string;
  /** The project's task list in Teamwork. */
  projectUrl: string;
  /** When this copy was read from Teamwork (ISO time). */
  syncedAt: string;
}

/**
 * The SEO roadmap, live from the board of Teamwork's "SEO Roadmap" project:
 * goals are its task lists, initiatives its cards. Throws when Teamwork cannot
 * be read.
 */
export async function getRoadmap(): Promise<Roadmap> {
  await requireSessionUser();
  const project = await fetchRoadmapProject();
  return {
    strategies: mapRoadmap(project.tasklists, project.tasks, project.baseUrl, project.stages),
    projectName: project.projectName,
    projectUrl: project.projectUrl,
    syncedAt: new Date((await roadmapSyncedAt()) ?? Date.now()).toISOString(),
  };
}

/** The roadmap's strategies, goal by goal in Teamwork's order. */
export async function getStrategies(): Promise<Strategy[]> {
  return (await getRoadmap()).strategies;
}
