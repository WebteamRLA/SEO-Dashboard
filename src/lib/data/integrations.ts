import "server-only";
import { buildDataSources, buildManagedTools, type DataSource, type LatestRun, type ManagedTool } from "@/lib/domain/integrations";
import { requireSessionUser } from "@/server/auth/session";
import { createDb, releaseDb } from "@/server/db/client";
import type { GoogleConnection, GoogleSourceId } from "@/lib/domain/google-sources";
import { getGoogleConnection } from "@/server/google/connections";
import type { TeamworkConnectionView } from "@/lib/domain/teamwork-site";
import type { FormsConnectionView } from "@/lib/domain/website-forms";
import { describeError } from "@/server/log";
import { quickBooksConfigured } from "@/server/quickbooks/config";
import { getConnection, type QuickBooksConnection } from "@/server/quickbooks/connection";
import { STALE_RUN_MS as AI_STALE_RUN_MS } from "@/server/ai-visibility/jobs";
import { STALE_RUN_MS } from "@/server/site-health/jobs";
import { getTeamworkConnection } from "@/server/teamwork/connection";
import { getFormsConnection } from "@/server/submissions/connection";

export interface IntegrationsData {
  sources: DataSource[];
  managed: ManagedTool[];
}

const RUN_FIELDS = { status: true, startedAt: true, finishedAt: true } as const;

/**
 * Every outside tool the dashboard uses and whether it is set up. Reads which
 * server settings are present (never their values) and a few stored facts:
 * the newest website form, the QuickBooks, Search Console, GA4, Teamwork and website form connections, the latest Site
 * health runs and the latest AI visibility check. Makes no calls to the
 * tools themselves, so the page stays fast.
 */
export async function getIntegrations(): Promise<IntegrationsData> {
  const user = await requireSessionUser();
  const db = createDb();
  let facts;
  try {
    const latestRun = (kind: string) =>
      db.siteHealthRun.findFirst({ where: { kind }, orderBy: { startedAt: "desc" }, select: RUN_FIELDS });
    const googleConnection = (source: GoogleSourceId) =>
      getGoogleConnection(source).catch((error): GoogleConnection | null => {
        console.error(`The ${source} connection could not be read:`, describeError(error));
        return null;
      });
    const [lastSubmission, speed, indexing, crawl, aiVisibility, quickbooks, searchConsole, analytics, teamwork, forms] = await Promise.all([
      db.formSubmission.findFirst({ orderBy: { submittedAt: "desc" }, select: { submittedAt: true } }),
      latestRun("speed"),
      latestRun("indexing"),
      latestRun("crawl"),
      // Guarded: the table is new, and a database without its migration should not break this page.
      db.aiVisibilityRun.findFirst({ orderBy: { startedAt: "desc" }, select: RUN_FIELDS }).catch((error) => {
        console.error("AI visibility runs could not be read:", describeError(error));
        return null;
      }),
      quickBooksConfigured()
        ? getConnection().catch((error): QuickBooksConnection | null => {
            console.error("QuickBooks connection could not be read:", describeError(error));
            return null;
          })
        : Promise.resolve(null),
      googleConnection("search-console"),
      googleConnection("analytics"),
      getTeamworkConnection().catch((error): TeamworkConnectionView | null => {
        console.error("The Teamwork connection could not be read:", describeError(error));
        return null;
      }),
      getFormsConnection().catch((error): FormsConnectionView | null => {
        console.error("The website form connection could not be read:", describeError(error));
        return null;
      }),
    ]);
    const toRun = (row: { status: string; startedAt: Date; finishedAt: Date | null } | null): LatestRun | null =>
      row ? { status: row.status, startedAt: row.startedAt.toISOString(), finishedAt: row.finishedAt?.toISOString() ?? null } : null;
    facts = {
      lastSubmissionAt: lastSubmission?.submittedAt.toISOString() ?? null,
      quickbooks,
      google: { "search-console": searchConsole, analytics },
      teamwork,
      forms,
      runs: { speed: toRun(speed), indexing: toRun(indexing), crawl: toRun(crawl), aiVisibility: toRun(aiVisibility) },
      canManage: user.role === "admin",
      now: Date.now(),
      staleRunMs: STALE_RUN_MS,
      aiStaleRunMs: AI_STALE_RUN_MS,
    };
  } finally {
    await releaseDb(db);
  }
  return { sources: buildDataSources(process.env, facts), managed: buildManagedTools(process.env, facts) };
}
