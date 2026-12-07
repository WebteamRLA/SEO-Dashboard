/**
 * The Teamwork site address an admin types, made safe to call: https only,
 * and only on teamwork.com (e.g. rightleft.teamwork.com or
 * rightleft.eu.teamwork.com), so the server never sends an API key elsewhere.
 * Returns the origin without a trailing slash, or null.
 */
export function normalizeTeamworkSite(input: string): string | null {
  const text = input.trim();
  if (!text) return null;
  let url: URL;
  try {
    url = new URL(/^[a-z]+:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  if (!/^[a-z0-9-]+(\.eu)?\.teamwork\.com$/.test(host)) return null;
  return `https://${host}`;
}

export interface TeamworkProject {
  id: string;
  name: string;
}

/** A Teamwork connection set on the dashboard, as pages may see it: never the API key. */
export type TeamworkConnectionView =
  | { mode: "off"; changedAt: string; changedBy: string }
  | {
      mode: "account";
      baseUrl: string;
      person: string | null;
      seoProject: TeamworkProject | null;
      pipelineProject: TeamworkProject | null;
      connectedAt: string;
      connectedBy: string;
    };

/** The projects in Teamwork's v3 project list pages, by name. */
export function parseTeamworkProjects(pages: unknown[]): TeamworkProject[] {
  const projects = new Map<string, TeamworkProject>();
  for (const page of pages) {
    for (const project of (page as { projects?: { id?: unknown; name?: unknown }[] } | null)?.projects ?? []) {
      const id = typeof project.id === "number" || typeof project.id === "string" ? String(project.id) : "";
      if (!/^\d+$/.test(id)) continue;
      projects.set(id, { id, name: typeof project.name === "string" && project.name.trim() ? project.name.trim() : `Project ${id}` });
    }
  }
  return [...projects.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** The API key owner's name from Teamwork's me.json (v3 or v1 shape). */
export function teamworkPersonName(json: unknown): string | null {
  const person = (json as { person?: Record<string, unknown> } | null)?.person;
  if (!person) return null;
  const first = person.firstName ?? person["first-name"];
  const last = person.lastName ?? person["last-name"];
  const name = [first, last].filter((part): part is string => typeof part === "string" && part.trim() !== "").join(" ");
  return name || null;
}
