import "server-only";
import { createSwrCache } from "@/server/cache/swr";
import { createDb, releaseDb } from "@/server/db/client";
import { leadColumn } from "@/lib/domain/lead-columns";
import {
  columnIdForStage,
  leadCardDescription,
  leadCardTitle,
  SOURCE_TAG,
  stageIdForColumn,
  TEAMWORK_BACKLOG_STAGE,
  type TeamworkStage,
} from "@/lib/domain/teamwork-lead-card";
import type { Lead } from "@/lib/types";
import { teamworkRequest, TeamworkRequestError } from "./client";
import { getTeamworkConfig, type TeamworkConfig } from "./config";

/**
 * Two-way sync between the dashboard's Leads board and the Teamwork Pipeline
 * board. Tagging a lead creates its card in Backlog; moving or deleting it in
 * the dashboard does the same in Teamwork at once. Moves made in Teamwork are
 * read back when a lead page loads (at most a minute old).
 */

interface BoardSetup {
  workflowId: number;
  stages: TeamworkStage[];
  tasklistId: number;
  /** Tag ids by name, for the source tag. */
  tags: Map<string, number>;
}

interface BoardTask {
  id: number;
  stageId: number;
  status: string;
}

interface BoardSnapshot {
  tasks: Map<number, BoardTask>;
  stages: TeamworkStage[];
  /** When Teamwork was read. Older than a dashboard move, it says nothing about that lead. */
  loadedAt: number;
}

/** Columns, task list and tags change rarely. */
const setupCache = createSwrCache<BoardSetup>({ freshMs: 10 * 60_000, staleMs: 60 * 60_000, failureMs: 30_000 });
/**
 * Where each card sits: read at most every 10 seconds per server, however many
 * pages are open (open lead pages ask every 5 seconds). Well inside Teamwork's
 * rate limit of about 150 requests a minute.
 */
const boardCache = createSwrCache<BoardSnapshot>({ freshMs: 10_000, staleMs: 10 * 60_000, failureMs: 30_000 });

interface TasksResponse {
  tasks: { id: number; status: string; workflowStages?: { workflowId: number; stageId: number }[] | null }[];
  included?: { workflows?: Record<string, { id: number }> };
}

async function loadSetup(config: TeamworkConfig): Promise<BoardSetup> {
  const project = config.pipelineProjectId;
  const [sample, lists, tags] = await Promise.all([
    teamworkRequest<TasksResponse>(config, "GET", `/projects/api/v3/projects/${project}/tasks.json?include=workflows&pageSize=50`),
    teamworkRequest<{ tasklists?: { id: number; name: string }[] }>(config, "GET", `/projects/api/v3/projects/${project}/tasklists.json`),
    teamworkRequest<{ tags?: { id: number; name: string }[] }>(config, "GET", "/projects/api/v3/tags.json?pageSize=500"),
  ]);
  const workflowId =
    Number(process.env.TEAMWORK_PIPELINE_WORKFLOW_ID) ||
    Object.values(sample.included?.workflows ?? {})[0]?.id ||
    sample.tasks.find((task) => task.workflowStages?.length)?.workflowStages?.[0]?.workflowId;
  if (!workflowId) throw new TeamworkRequestError("The Teamwork Pipeline project has no board columns.");
  const tasklistId = lists.tasklists?.[0]?.id;
  if (!tasklistId) throw new TeamworkRequestError("The Teamwork Pipeline project has no task list for new cards.");
  const stages = await teamworkRequest<{ stages?: TeamworkStage[] }>(
    config,
    "GET",
    `/projects/api/v3/workflows/${workflowId}/stages.json?pageSize=100`,
  );
  return {
    workflowId,
    stages: (stages.stages ?? []).map((stage) => ({ id: stage.id, name: stage.name })),
    tasklistId,
    tags: new Map((tags.tags ?? []).map((tag) => [tag.name.trim().toLowerCase(), tag.id])),
  };
}

function setup(config: TeamworkConfig) {
  return setupCache(config.pipelineProjectId, () => loadSetup(config));
}

async function loadBoard(config: TeamworkConfig): Promise<BoardSnapshot> {
  const { stages, workflowId } = await setup(config);
  const response = await teamworkRequest<TasksResponse>(
    config,
    "GET",
    `/projects/api/v3/projects/${config.pipelineProjectId}/tasks.json?includeCompletedTasks=true&include=workflows&pageSize=500`,
  );
  const tasks = new Map<number, BoardTask>();
  for (const task of response.tasks) {
    const placement = task.workflowStages?.find((entry) => entry.workflowId === workflowId) ?? task.workflowStages?.[0];
    tasks.set(task.id, { id: task.id, status: task.status, stageId: placement?.stageId ?? TEAMWORK_BACKLOG_STAGE });
  }
  return { tasks, stages, loadedAt: Date.now() };
}

/** The card's page in Teamwork. */
export function teamworkCardUrl(taskId: number): string | null {
  const base = process.env.TEAMWORK_BASE_URL?.trim().replace(/\/$/, "");
  return base ? `${base}/app/tasks/${taskId}` : null;
}

/** Creates the lead's card in Teamwork's Backlog, tagged by source. Returns the card's id. */
export async function createLeadCard(lead: Lead): Promise<number> {
  const config = getTeamworkConfig();
  const { tasklistId, tags } = await setup(config);
  const tagName = SOURCE_TAG[lead.attribution.source];
  const tagId = tagName ? tags.get(tagName.toLowerCase()) : undefined;
  const task = {
    name: leadCardTitle(lead),
    description: leadCardDescription(lead),
    ...(tagId ? { tagIds: [tagId] } : {}),
  };
  const path = `/projects/api/v3/tasklists/${tasklistId}/tasks.json`;
  type Created = { task?: { id: number } };
  let created: Created;
  try {
    // Plain text keeps the template's line breaks.
    created = await teamworkRequest<Created>(config, "POST", path, { task: { ...task, descriptionContentType: "TEXT" } });
  } catch (error) {
    // A Teamwork site that does not take the content type: send the card without it.
    if (!(error instanceof TeamworkRequestError) || !/ 4(00|22) /.test(error.message)) throw error;
    created = await teamworkRequest<Created>(config, "POST", path, { task });
  }
  const id = created.task?.id;
  if (!id) throw new TeamworkRequestError("Teamwork did not return the new card.");
  return id;
}

/** Moves the card to the column of the same name in Teamwork. */
export async function moveLeadCard(taskId: number, columnId: string): Promise<void> {
  const config = getTeamworkConfig();
  const { workflowId, stages } = await setup(config);
  const stageId = stageIdForColumn(columnId, stages);
  if (stageId === null) {
    throw new TeamworkRequestError(`Teamwork's Pipeline board has no "${leadColumn(columnId).name}" column.`);
  }
  if (stageId === TEAMWORK_BACKLOG_STAGE) {
    // Backlog is not a stage in Teamwork, so the card is placed with stage 0.
    try {
      await teamworkRequest(config, "PATCH", `/projects/api/v3/tasks/${taskId}/workflows/${workflowId}.json`, {
        stageId: TEAMWORK_BACKLOG_STAGE,
        positionAfterTask: -1,
      });
    } catch (error) {
      if (!(error instanceof TeamworkRequestError) || !/ 4\d\d /.test(error.message)) throw error;
      await teamworkRequest(config, "POST", `/projects/api/v3/workflows/${workflowId}/stages/${TEAMWORK_BACKLOG_STAGE}/tasks.json`, {
        taskIds: [taskId],
      });
    }
  } else {
    await teamworkRequest(config, "POST", `/projects/api/v3/workflows/${workflowId}/stages/${stageId}/tasks.json`, {
      taskIds: [taskId],
    });
  }
}

/** Deletes the card. Teamwork keeps deleted tasks in its trash for a while. A card already gone counts as deleted. */
export async function deleteLeadCard(taskId: number): Promise<void> {
  const config = getTeamworkConfig();
  try {
    await teamworkRequest(config, "DELETE", `/projects/api/v3/tasks/${taskId}.json`);
  } catch (error) {
    if (error instanceof TeamworkRequestError && / 404 /.test(error.message)) return;
    throw error;
  }
}

/** A move made in the dashboard this long before Teamwork was read is not overwritten by that read. */
const MOVE_GRACE_MS = 5_000;

/**
 * Reads where each lead's card sits in Teamwork and moves the dashboard's
 * leads to match. A lead moved in the dashboard after Teamwork was read keeps
 * its new column: that read predates the move. So does a lead a Teamwork
 * webhook updated after that read. Returns how many leads moved.
 */
export async function pullLeadColumns(): Promise<number> {
  const config = getTeamworkConfig();
  const board = await boardCache(config.pipelineProjectId, () => loadBoard(config));
  const db = createDb();
  try {
    const rows = await db.formSubmission.findMany({
      where: { isLead: true, teamworkTaskId: { not: null } },
      select: { id: true, teamworkTaskId: true, leadColumn: true, leadMovedAt: true, teamworkSyncedAt: true },
    });
    const updates = rows.flatMap((row) => {
      const task = board.tasks.get(row.teamworkTaskId!);
      if (!task) return [];
      const columnId = columnIdForStage(task.stageId, board.stages);
      if (!columnId || columnId === row.leadColumn) return [];
      if (row.leadMovedAt && row.leadMovedAt.getTime() + MOVE_GRACE_MS > board.loadedAt) return [];
      if (row.teamworkSyncedAt && row.teamworkSyncedAt.getTime() > board.loadedAt) return [];
      return [
        db.formSubmission.update({
          where: { id: row.id },
          data: { leadColumn: columnId, teamworkSyncedAt: new Date(board.loadedAt) },
        }),
      ];
    });
    if (updates.length > 0) await db.$transaction(updates);
    return updates.length;
  } finally {
    await releaseDb(db);
  }
}

/**
 * A Teamwork webhook said this card changed: read the card from Teamwork and
 * move its lead to match, at once. The webhook's own body is not trusted for
 * the column. Returns whether a lead moved.
 */
export async function pullLeadCard(taskId: number): Promise<boolean> {
  const db = createDb();
  try {
    const row = await db.formSubmission.findUnique({
      where: { teamworkTaskId: taskId },
      select: { id: true, isLead: true, leadColumn: true, leadMovedAt: true },
    });
    if (!row?.isLead) return false;
    const config = getTeamworkConfig();
    const [{ stages, workflowId }, response] = await Promise.all([
      setup(config),
      teamworkRequest<{ task?: TasksResponse["tasks"][number] }>(
        config,
        "GET",
        `/projects/api/v3/tasks/${taskId}.json?include=workflows`,
      ),
    ]);
    const readAt = Date.now();
    const placement =
      response.task?.workflowStages?.find((entry) => entry.workflowId === workflowId) ?? response.task?.workflowStages?.[0];
    const columnId = columnIdForStage(placement?.stageId ?? TEAMWORK_BACKLOG_STAGE, stages);
    if (!columnId) return false;
    // The echo of a move just made in the dashboard: nothing to do.
    if (columnId === row.leadColumn) {
      await db.formSubmission.update({ where: { id: row.id }, data: { teamworkSyncedAt: new Date(readAt) } });
      return false;
    }
    if (row.leadMovedAt && row.leadMovedAt.getTime() > readAt) return false;
    await db.formSubmission.update({
      where: { id: row.id },
      data: { leadColumn: columnId, teamworkSyncedAt: new Date(readAt) },
    });
    return true;
  } finally {
    await releaseDb(db);
  }
}

/**
 * A fingerprint of the leads: it changes whenever any lead is tagged, moved,
 * deleted or edited. Open lead pages compare it to decide whether to reload.
 */
export async function leadsVersion(): Promise<string> {
  const db = createDb();
  try {
    const result = await db.formSubmission.aggregate({
      where: { isLead: true },
      _count: { _all: true },
      _max: { updatedAt: true },
    });
    return `${result._count._all}:${result._max.updatedAt?.getTime() ?? 0}`;
  } finally {
    await releaseDb(db);
  }
}
