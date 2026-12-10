import "server-only";
import { createHash } from "node:crypto";
import { createSwrCache } from "@/server/cache/swr";
import { createDb, releaseDb } from "@/server/db/client";
import { leadColumn } from "@/lib/domain/lead-columns";
import {
  columnIdForStage,
  LEAD_CARD_ASSIGNEE,
  leadCardAssigneeId,
  leadCardTask,
  SOURCE_TAG,
  stageIdForColumn,
  TEAMWORK_BACKLOG_STAGE,
  teamworkCardToLead,
  type TeamworkCard,
  type TeamworkPerson,
  type TeamworkStage,
} from "@/lib/domain/teamwork-lead-card";
import { instantDay } from "@/lib/format";
import type { Lead } from "@/lib/types";
import { describeError } from "@/server/log";
import { teamworkRequest, TeamworkRequestError } from "./client";
import { getTeamworkConfig, type TeamworkConfig } from "./config";

/**
 * Two-way sync between the dashboard's Leads board and the Teamwork Pipeline
 * board. Tagging a lead creates its card in First Contact; moving or deleting it in
 * the dashboard does the same in Teamwork at once. Moves made in Teamwork are
 * read back when a lead page loads (at most a minute old).
 */

interface BoardSetup {
  workflowId: number;
  stages: TeamworkStage[];
  tasklistId: number;
  /** Tag ids by name, for the source tag. */
  tags: Map<string, number>;
  /** Who new cards are assigned to. Null when they are not on the project. */
  assigneeId: number | null;
}

interface BoardTask {
  id: number;
  stageId: number;
  status: string;
  name: string;
  description: string | null;
  tagNames: string[];
  owners: string[];
  createdAt: string | null;
  startDate: string | null;
  dueDate: string | null;
  updatedAt: string | null;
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
  tasks: {
    id: number;
    status: string;
    name?: string;
    description?: string | null;
    tagIds?: number[] | null;
    assigneeUserIds?: number[] | null;
    createdAt?: string | null;
    startDate?: string | null;
    dueDate?: string | null;
    updatedAt?: string | null;
    workflowStages?: { workflowId: number; stageId: number }[] | null;
  }[];
  included?: {
    workflows?: Record<string, { id: number }>;
    tags?: Record<string, { id: number; name: string }>;
    users?: Record<string, { id: number; firstName?: string; lastName?: string }>;
  };
}

async function loadSetup(config: TeamworkConfig): Promise<BoardSetup> {
  const project = config.pipelineProjectId;
  const [sample, lists, tags, people] = await Promise.all([
    teamworkRequest<TasksResponse>(config, "GET", `/projects/api/v3/projects/${project}/tasks.json?include=workflows&pageSize=50`),
    teamworkRequest<{ tasklists?: { id: number; name: string }[] }>(config, "GET", `/projects/api/v3/projects/${project}/tasklists.json`),
    teamworkRequest<{ tags?: { id: number; name: string }[] }>(config, "GET", "/projects/api/v3/tags.json?pageSize=500"),
    // Without the people, cards are still made, just not assigned.
    teamworkRequest<{ people?: TeamworkPerson[] }>(config, "GET", `/projects/api/v3/projects/${project}/people.json?pageSize=500`).catch(
      (error: unknown) => {
        console.error("Reading the Teamwork Pipeline project's people failed:", describeError(error));
        return { people: [] };
      },
    ),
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
    assigneeId: leadCardAssigneeId(people.people ?? []),
  };
}

function setup(config: TeamworkConfig) {
  return setupCache(`${config.baseUrl}|${config.pipelineProjectId}`, () => loadSetup(config));
}

async function loadBoard(config: TeamworkConfig): Promise<BoardSnapshot> {
  const { stages, workflowId } = await setup(config);
  const response = await teamworkRequest<TasksResponse>(
    config,
    "GET",
    `/projects/api/v3/projects/${config.pipelineProjectId}/tasks.json?includeCompletedTasks=true&include=workflows,tags,users&pageSize=500`,
  );
  const tagName = new Map(Object.values(response.included?.tags ?? {}).map((tag) => [tag.id, tag.name]));
  const userName = new Map(
    Object.values(response.included?.users ?? {}).map((user) => [user.id, [user.firstName, user.lastName].filter(Boolean).join(" ")]),
  );
  const tasks = new Map<number, BoardTask>();
  for (const task of response.tasks) {
    const placement = task.workflowStages?.find((entry) => entry.workflowId === workflowId) ?? task.workflowStages?.[0];
    tasks.set(task.id, {
      id: task.id,
      status: task.status,
      stageId: placement?.stageId ?? TEAMWORK_BACKLOG_STAGE,
      name: task.name ?? "",
      description: task.description ?? null,
      tagNames: (task.tagIds ?? []).flatMap((id) => (tagName.has(id) ? [tagName.get(id)!] : [])),
      owners: (task.assigneeUserIds ?? []).flatMap((id) => (userName.get(id) ? [userName.get(id)!] : [])),
      createdAt: task.createdAt ?? null,
      startDate: task.startDate ?? null,
      dueDate: task.dueDate ?? null,
      updatedAt: task.updatedAt ?? null,
    });
  }
  return { tasks, stages, loadedAt: Date.now() };
}

/** The Teamwork site cards link to, or null when Teamwork is not connected. */
export async function teamworkSite(): Promise<string | null> {
  return (await getTeamworkConfig().catch(() => null))?.baseUrl ?? null;
}

/** The card's page in Teamwork. */
export function teamworkCardUrl(site: string | null, taskId: number): string | null {
  return site ? `${site}/app/tasks/${taskId}` : null;
}

/**
 * Creates the lead's card, tagged by source, high priority, dated today and
 * assigned. Teamwork puts it in Backlog: the caller moves it. Returns its id.
 */
export async function createLeadCard(lead: Lead): Promise<number> {
  const config = await getTeamworkConfig();
  const { tasklistId, tags, assigneeId } = await setup(config);
  const tagName = SOURCE_TAG[lead.attribution.source];
  const tagId = (tagName && tags.get(tagName.toLowerCase())) || null;
  if (!assigneeId) console.error(`A lead's Teamwork card is not assigned: ${LEAD_CARD_ASSIGNEE} was not found on the Pipeline project.`);
  const task = leadCardTask(lead, { tagId, assigneeId, today: instantDay(new Date().toISOString()) });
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

/**
 * Cards moved from the dashboard, by card id. The board is read at most every
 * 10 seconds, so a read from just before a move would put the card back; for
 * cards made in Teamwork (which the database does not hold) this keeps the
 * new column until Teamwork has been read after the move.
 */
const recentMoves = new Map<number, { columnId: string; at: number }>();

/** Moves the card to the column of the same name in Teamwork. */
export async function moveLeadCard(taskId: number, columnId: string): Promise<void> {
  const config = await getTeamworkConfig();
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
  recentMoves.set(taskId, { columnId, at: Date.now() });
}

/** Deletes the card. Teamwork keeps deleted tasks in its trash for a while. A card already gone counts as deleted. */
export async function deleteLeadCard(taskId: number): Promise<void> {
  const config = await getTeamworkConfig();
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
  const config = await getTeamworkConfig();
  const board = await boardCache(`${config.baseUrl}|${config.pipelineProjectId}`, () => loadBoard(config));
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
    const config = await getTeamworkConfig();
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
    // Teamwork down or unset: the website leads alone still say when to reload.
    const cards = await teamworkCardsVersion().catch(() => "none");
    return `${result._count._all}:${result._max.updatedAt?.getTime() ?? 0}:${cards}`;
  } finally {
    await releaseDb(db);
  }
}

/** Open cards on the board that are not a website lead's card: deals the team added in Teamwork by hand. */
async function handMadeCards(board: BoardSnapshot): Promise<BoardTask[]> {
  const db = createDb();
  let linked: Set<number>;
  try {
    const rows = await db.formSubmission.findMany({ where: { teamworkTaskId: { not: null } }, select: { teamworkTaskId: true } });
    linked = new Set(rows.map((row) => row.teamworkTaskId!));
  } finally {
    await releaseDb(db);
  }
  return [...board.tasks.values()].filter((task) => task.status !== "completed" && !linked.has(task.id));
}

/**
 * The deals made by hand on the Teamwork Pipeline board, as leads: shown on the
 * Leads list and board (and counted on Overview) next to the website leads, and
 * moved both ways like them. Read live from Teamwork; nothing is stored.
 */
export async function teamworkCardLeads(): Promise<Lead[]> {
  const config = await getTeamworkConfig();
  const board = await boardCache(`${config.baseUrl}|${config.pipelineProjectId}`, () => loadBoard(config));
  const cards = await handMadeCards(board);
  return cards.flatMap((task) => {
    let columnId = columnIdForStage(task.stageId, board.stages);
    const moved = recentMoves.get(task.id);
    if (moved && board.loadedAt < moved.at + MOVE_GRACE_MS) columnId = moved.columnId;
    else if (moved) recentMoves.delete(task.id);
    if (!columnId) return [];
    const card: TeamworkCard = {
      id: task.id,
      name: task.name,
      description: task.description,
      tagNames: task.tagNames,
      owners: task.owners,
      createdAt: task.createdAt,
      startDate: task.startDate,
      dueDate: task.dueDate,
      columnId,
    };
    return [teamworkCardToLead(card, teamworkCardUrl(config.baseUrl, task.id))];
  });
}

/** A fingerprint of the hand-made cards: changes when one is added, moved, renamed or closed in Teamwork. */
async function teamworkCardsVersion(): Promise<string> {
  const config = await getTeamworkConfig();
  const board = await boardCache(`${config.baseUrl}|${config.pipelineProjectId}`, () => loadBoard(config));
  const hash = createHash("sha256");
  for (const task of [...board.tasks.values()].sort((a, b) => a.id - b.id)) {
    hash.update(`${task.id}:${task.stageId}:${task.status}:${task.updatedAt ?? ""}|`);
  }
  return hash.digest("hex").slice(0, 16);
}
