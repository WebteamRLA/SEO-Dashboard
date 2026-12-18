import "server-only";
import { teamworkRequest, TeamworkRequestError } from "./client";
import { getTeamworkConfig, TeamworkConfigError } from "./config";

/**
 * Tasks the AI agents add to the SEO project, so approved findings show up in
 * Tasks with the rest of the team's work. Each goes in the "General tasks"
 * list (where SEO work lives) with the SEOTeam tag. Both are found by name,
 * so a renamed list or tag degrades to "first list" and "no tag", not a failure.
 */

const TASKLIST_NAME = "general tasks";
const TAG_NAME = "seoteam";

interface NewSeoTask {
  name: string;
  /** Plain text; line breaks are kept. */
  description: string;
}

async function setup(projectId: string, config: Awaited<ReturnType<typeof getTeamworkConfig>>) {
  const [lists, tags] = await Promise.all([
    teamworkRequest<{ tasklists?: { id: number; name: string }[] }>(config, "GET", `/projects/api/v3/projects/${projectId}/tasklists.json`),
    teamworkRequest<{ tags?: { id: number; name: string }[] }>(config, "GET", `/projects/api/v3/tags.json?searchTerm=SEOTeam`).catch(() => ({ tags: [] })),
  ]);
  const all = lists.tasklists ?? [];
  const tasklist = all.find((list) => list.name.trim().toLowerCase() === TASKLIST_NAME) ?? all[0];
  if (!tasklist) throw new TeamworkRequestError("The SEO project in Teamwork has no task list to add the task to.");
  const tag = (tags.tags ?? []).find((item) => item.name.trim().toLowerCase() === TAG_NAME);
  return { tasklistId: tasklist.id, tagId: tag?.id ?? null };
}

/** Adds the task to the SEO project and returns its id and its page in Teamwork. */
export async function createSeoTask(task: NewSeoTask): Promise<{ id: number; url: string }> {
  const config = await getTeamworkConfig();
  const { tasklistId, tagId } = await setup(config.projectId, config);
  const path = `/projects/api/v3/tasklists/${tasklistId}/tasks.json`;
  const body = { name: task.name.slice(0, 250), description: task.description, ...(tagId ? { tagIds: [tagId] } : {}) };
  type Created = { task?: { id: number } };
  let created: Created;
  try {
    created = await teamworkRequest<Created>(config, "POST", path, { task: { ...body, descriptionContentType: "TEXT" } });
  } catch (error) {
    // A Teamwork site that does not take the content type: send the task without it.
    if (!(error instanceof TeamworkRequestError) || !/ 4(00|22) /.test(error.message)) throw error;
    created = await teamworkRequest<Created>(config, "POST", path, { task: body });
  }
  const id = created.task?.id;
  if (!id) throw new TeamworkRequestError("Teamwork did not return the new task.");
  return { id, url: `${config.baseUrl}/app/tasks/${id}` };
}

/** Errors that prove Teamwork made no task: not connected, or it refused the request. Any other failure may have made one. */
export function nothingCreated(error: unknown): boolean {
  if (error instanceof TeamworkConfigError) return true;
  return error instanceof TeamworkRequestError && / 4\d\d /.test(error.message);
}
