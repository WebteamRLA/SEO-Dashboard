import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { TeamworkConnectionView, TeamworkProject } from "@/lib/domain/teamwork-site";
import { createDb, releaseDb } from "@/server/db/client";
import { createSealer } from "@/server/secrets/seal";

/**
 * Where Teamwork data comes from, kept in application_setting:
 *
 * - nothing saved: TEAMWORK_BASE_URL and TEAMWORK_API_KEY in the server
 *   settings, as before;
 * - "account": a Teamwork site and API key an admin entered on Settings ›
 *   Integration, with the key encrypted, and the two projects they chose;
 * - "off": an admin disconnected Teamwork. The server settings do not take
 *   over again until an admin connects or switches back.
 */
const SETTING = "teamwork.connection";
const { seal, unseal } = createSealer("teamwork-api-key", "Teamwork");

interface StoredOff {
  mode: "off";
  changedAt: string;
  changedBy: string;
}

interface StoredAccount {
  mode: "account";
  /** e.g. https://rightleft.teamwork.com, no trailing slash. */
  baseUrl: string;
  /** Whose API key it is, as Teamwork names them. */
  person: string | null;
  /** The SEO project (Work tracker) and the Pipeline project (Leads board); null until chosen. */
  seoProject: TeamworkProject | null;
  pipelineProject: TeamworkProject | null;
  connectedAt: string;
  connectedBy: string;
  apiKey: string;
}

type Stored = StoredOff | StoredAccount;

/** What pages may show about the connection: never the key. Null: nothing saved, so the server settings apply. */
export type TeamworkConnection = TeamworkConnectionView;

function parse(value: unknown): Stored | null {
  const row = value as { mode?: unknown; changedAt?: unknown; apiKey?: unknown; baseUrl?: unknown } | null;
  if (row?.mode === "off" && typeof row.changedAt === "string") return row as StoredOff;
  if (row?.mode === "account" && typeof row.apiKey === "string" && typeof row.baseUrl === "string") return row as StoredAccount;
  return null;
}

const publicView = (stored: Stored): TeamworkConnection =>
  stored.mode === "off"
    ? { mode: "off", changedAt: stored.changedAt, changedBy: stored.changedBy }
    : {
        mode: "account",
        baseUrl: stored.baseUrl,
        person: stored.person,
        seoProject: stored.seoProject,
        pipelineProject: stored.pipelineProject,
        connectedAt: stored.connectedAt,
        connectedBy: stored.connectedBy,
      };

/** Every Teamwork call reads the setting: a short memory keeps that off the database. */
const READ_TTL_MS = 15_000;
let memo: { at: number; value: Stored | null } | null = null;

async function read(fresh = false): Promise<Stored | null> {
  if (!fresh && memo && Date.now() - memo.at < READ_TTL_MS) return memo.value;
  const db = createDb();
  try {
    const row = await db.applicationSetting.findUnique({ where: { key: SETTING } });
    const value = row ? parse(row.value) : null;
    memo = { at: Date.now(), value };
    return value;
  } finally {
    await releaseDb(db);
  }
}

async function write(value: Stored | null): Promise<void> {
  const db = createDb();
  try {
    if (value) {
      const json = value as unknown as Prisma.InputJsonValue;
      await db.applicationSetting.upsert({ where: { key: SETTING }, create: { key: SETTING, value: json }, update: { value: json } });
    } else {
      await db.applicationSetting.deleteMany({ where: { key: SETTING } });
    }
  } finally {
    await releaseDb(db);
    memo = null;
  }
}

/** The saved connection with its key decrypted, for the config. Null: nothing saved. */
export async function readTeamworkSetting(): Promise<
  { mode: "off" } | { mode: "account"; baseUrl: string; apiKey: string; seoProjectId: string | null; pipelineProjectId: string | null } | null
> {
  const stored = await read();
  if (!stored) return null;
  if (stored.mode === "off") return { mode: "off" };
  return {
    mode: "account",
    baseUrl: stored.baseUrl,
    apiKey: unseal(stored.apiKey),
    seoProjectId: stored.seoProject?.id ?? null,
    pipelineProjectId: stored.pipelineProject?.id ?? null,
  };
}

export async function getTeamworkConnection(): Promise<TeamworkConnection | null> {
  const stored = await read(true);
  return stored ? publicView(stored) : null;
}

/** Saves a Teamwork site and key an admin entered and the dashboard checked. */
export async function saveTeamworkAccount(input: {
  baseUrl: string;
  apiKey: string;
  person: string | null;
  seoProject: TeamworkProject | null;
  pipelineProject: TeamworkProject | null;
  connectedBy: string;
}): Promise<void> {
  await write({
    mode: "account",
    baseUrl: input.baseUrl,
    person: input.person,
    seoProject: input.seoProject,
    pipelineProject: input.pipelineProject,
    connectedAt: new Date().toISOString(),
    connectedBy: input.connectedBy,
    apiKey: seal(input.apiKey),
  });
}

/** Picks the SEO and Pipeline projects of the connected Teamwork site. */
export async function chooseTeamworkProjects(seoProject: TeamworkProject, pipelineProject: TeamworkProject): Promise<void> {
  const stored = await read(true);
  if (stored?.mode !== "account") throw new Error("No Teamwork site is connected on the dashboard.");
  await write({ ...stored, seoProject, pipelineProject });
}

/** Turns Teamwork off. An API key cannot be cancelled from outside: it is deleted here. */
export async function disconnectTeamwork(changedBy: string): Promise<void> {
  await write({ mode: "off", changedAt: new Date().toISOString(), changedBy });
}

/** Forgets any connected site and goes back to the server settings. */
export async function revertTeamworkToServerSettings(): Promise<void> {
  await write(null);
}
