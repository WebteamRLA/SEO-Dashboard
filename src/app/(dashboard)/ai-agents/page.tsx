import type { Metadata } from "next";
import { PageBody, PageHeader } from "@/components/layout/page-header";
import { AgentsOverview } from "@/features/ai-agents/agents-overview";
import { getAgentLiveSummaries } from "@/lib/data/agents";
import { getAiAgents } from "@/lib/data/operations";

export const metadata: Metadata = { title: "AI Agents" };

export default async function AiAgentsPage() {
  const [agents, live] = await Promise.all([getAiAgents(), getAgentLiveSummaries()]);

  return (
    <PageBody>
      <PageHeader
        title="AI Agents"
        description="The automated checks and assistants working alongside the SEO team."
      />
      <AgentsOverview agents={agents} live={live} />
    </PageBody>
  );
}
