import type { Metadata } from "next";
import { Integrations } from "@/features/settings/integrations";
import { getIntegrations } from "@/lib/data/integrations";

export const metadata: Metadata = { title: "Integrations" };

export default async function IntegrationsPage() {
  const { sources, managed } = await getIntegrations();
  return <Integrations sources={sources} managed={managed} />;
}
