import "server-only";
import { requireSessionUser } from "@/server/auth/session";
import { fetchRoadmapProject, fetchSeoProjectTasks, roadmapSyncedAt } from "@/server/teamwork/client";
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
 * The SEO roadmap, live from Teamwork's "SEO Roadmap" project: goals are its
 * task lists, strategies its tasks, initiatives their subtasks plus the SEO
 * project's tasks tagged "S <strategy>". Throws when Teamwork cannot be read.
 */
export async function getRoadmap(): Promise<Roadmap> {
  await requireSessionUser();
  const [project, seo] = await Promise.all([fetchRoadmapProject(), fetchSeoProjectTasks()]);
  return {
    strategies: mapRoadmap(project.tasklists, project.tasks, project.baseUrl, {
      tasks: seo.response.tasks,
      tags: seo.response.included?.tags ?? {},
    }),
    projectName: project.projectName,
    projectUrl: project.projectUrl,
    syncedAt: new Date((await roadmapSyncedAt()) ?? Date.now()).toISOString(),
  };
}

/** The roadmap's strategies, goal by goal in Teamwork's order. */
export async function getStrategies(): Promise<Strategy[]> {
  return (await getRoadmap()).strategies;
}
