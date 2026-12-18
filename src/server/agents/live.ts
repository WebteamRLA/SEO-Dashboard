import type { AgentSlug } from "@/lib/types";
import { aiAgents } from "@/mocks/operations";

/** An agent runs only while the catalogue says "live"; one marked "planned" is built but switched off. */
export function isAgentLive(slug: AgentSlug): boolean {
  return aiAgents.find((agent) => agent.slug === slug)?.status === "live";
}
