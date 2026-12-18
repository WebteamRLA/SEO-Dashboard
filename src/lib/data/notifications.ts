import "server-only";
import { cookies } from "next/headers";
import { getWorkTrackerData } from "@/lib/data/work";
import { getRecentLeads } from "@/lib/data/leads";
import { getNewBrokenLinks } from "@/lib/data/agents";
import { getRankUpdate } from "@/lib/data/rank-agent";
import type { AppNotification, ISODate, Lead, Task } from "@/lib/types";
import { notificationPreferences as CATALOG } from "@/mocks/operations";
import { requireSessionUser } from "@/server/auth/session";
import { createDb, releaseDb } from "@/server/db/client";
import { BROKEN_LINK_WINDOW_DAYS, buildNotificationFeed, LEAD_WINDOW_DAYS, MAX_ITEMS, RANK_WINDOW_DAYS, type NewBrokenLink, type RankUpdate } from "@/server/notifications/feed";
import { BROKEN_LINK_EVENT, NEW_LEAD_EVENT, RANK_EVENT, wants } from "@/server/notifications/preferences";
import { parseSeenAt, SEEN_COOKIE } from "@/server/notifications/seen";

/** SEO tasks for the feed. Teamwork being down or unset only drops task items. */
async function feedTasks(): Promise<Task[]> {
  try {
    return (await getWorkTrackerData()).tasks;
  } catch (error) {
    console.warn("Notifications: Teamwork tasks unavailable", error instanceof Error ? error.message : error);
    return [];
  }
}

/** Leads recent enough for the feed. A database hiccup only drops lead items. */
async function feedLeads(today: ISODate): Promise<Lead[]> {
  try {
    return await getRecentLeads(today, LEAD_WINDOW_DAYS);
  } catch (error) {
    console.warn("Notifications: recent leads unavailable", error instanceof Error ? error.message : error);
    return [];
  }
}

/** Which bell items the signed-in person wants. Each is on unless they turned it off. */
async function wantsInApp(): Promise<{ leads: boolean; brokenLinks: boolean; rankings: boolean }> {
  const user = await requireSessionUser();
  const db = createDb();
  try {
    const saved = await db.notificationPreference.findMany({
      where: { userId: user.id, eventId: { in: [NEW_LEAD_EVENT, BROKEN_LINK_EVENT, RANK_EVENT] } },
      select: { eventId: true, email: true, inApp: true },
    });
    const inApp = (eventId: string) => wants(CATALOG, saved, eventId, "inApp");
    return { leads: inApp(NEW_LEAD_EVENT), brokenLinks: inApp(BROKEN_LINK_EVENT), rankings: inApp(RANK_EVENT) };
  } catch {
    return { leads: true, brokenLinks: true, rankings: false };
  } finally {
    await releaseDb(db);
  }
}

/** Broken links new this week. A database hiccup only drops these items. */
async function feedBrokenLinks(): Promise<NewBrokenLink[]> {
  try {
    return await getNewBrokenLinks(new Date(Date.now() - BROKEN_LINK_WINDOW_DAYS * 86_400_000), MAX_ITEMS);
  } catch (error) {
    console.warn("Notifications: broken links unavailable", error instanceof Error ? error.message : error);
    return [];
  }
}

/** The latest weekly ranking comparison, if it ran this week. */
async function feedRankUpdate(): Promise<RankUpdate | null> {
  try {
    return await getRankUpdate(new Date(Date.now() - RANK_WINDOW_DAYS * 86_400_000));
  } catch (error) {
    console.warn("Notifications: rankings unavailable", error instanceof Error ? error.message : error);
    return null;
  }
}

/** The topbar feed: recent leads (unless turned off in settings) plus SEO tasks completed or overdue. */
export async function getNotificationFeed(today: ISODate): Promise<AppNotification[]> {
  // All in parallel: the leads query is small, so it runs even when the person turned lead items off.
  const [tasks, cookieStore, show, recentLeads, brokenLinks, rankUpdate] = await Promise.all([
    feedTasks(),
    cookies(),
    wantsInApp(),
    feedLeads(today),
    feedBrokenLinks(),
    feedRankUpdate(),
  ]);
  return buildNotificationFeed({
    leads: show.leads ? recentLeads : [],
    brokenLinks: show.brokenLinks ? brokenLinks : [],
    rankUpdate: show.rankings ? rankUpdate : null,
    tasks,
    today,
    seenAt: parseSeenAt(cookieStore.get(SEEN_COOKIE)?.value),
  });
}
