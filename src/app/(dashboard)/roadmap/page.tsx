import type { Metadata } from "next";
import { TriangleAlert } from "lucide-react";
import { EmptyState } from "@/components/data/empty-state";
import { PageBody, PageHeader } from "@/components/layout/page-header";
import { StrategyRoadmap } from "@/features/roadmap/strategy-roadmap";
import { SyncRoadmapButton } from "@/features/roadmap/sync-roadmap-button";
import { getToday } from "@/lib/data/calendar";
import { getRoadmap } from "@/lib/data/strategy";
import { describeError } from "@/server/log";

export const metadata: Metadata = { title: "Strategy Roadmap" };

export default async function RoadmapPage() {
  const [roadmap, today] = await Promise.all([
    getRoadmap().catch((error: unknown): { error: string } => {
      console.error("The SEO roadmap could not be read from Teamwork:", describeError(error));
      return { error: error instanceof Error ? error.message : "Teamwork could not be read." };
    }),
    getToday(),
  ]);

  return (
    <PageBody>
      <PageHeader
        title="Strategy Roadmap"
        description="Goals, the strategies under each, and their initiatives · Live from Teamwork"
        actions={<SyncRoadmapButton syncedAt={"error" in roadmap ? undefined : roadmap.syncedAt} />}
      />
      {"error" in roadmap ? (
        <EmptyState icon={TriangleAlert} title="The roadmap could not be read from Teamwork" description={`${roadmap.error} Try again in a minute.`} />
      ) : (
        <StrategyRoadmap
          strategies={roadmap.strategies}
          tagged={roadmap.tagged}
          today={today}
          projectName={roadmap.projectName}
          projectUrl={roadmap.projectUrl}
        />
      )}
    </PageBody>
  );
}
