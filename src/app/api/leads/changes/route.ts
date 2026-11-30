import { getSessionUser } from "@/server/auth/session";
import { describeError } from "@/server/log";
import { leadsVersion, pullLeadColumns } from "@/server/teamwork/lead-cards";

/**
 * Asked every few seconds by open lead pages: brings leads up to date with the
 * Teamwork board (Teamwork itself is read at most every 10 seconds), then
 * answers with a fingerprint of the leads. The page reloads its data only when
 * the fingerprint changes.
 */
export async function GET() {
  if (!(await getSessionUser())) return Response.json({ error: "unauthorized" }, { status: 401 });
  try {
    await pullLeadColumns();
  } catch (error) {
    // Teamwork down or unset: the leads in the database are still right.
    console.warn("Teamwork columns not read:", describeError(error));
  }
  try {
    return Response.json({ version: await leadsVersion() }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    console.error("Leads version failed:", describeError(error));
    return Response.json({ error: "unavailable" }, { status: 503 });
  }
}
