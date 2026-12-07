import type { Metadata } from "next";
import { AiVisibilitySettings } from "@/features/settings/ai-visibility-settings";
import { getAiVisibilityConfig } from "@/server/ai-visibility/config";
import { requireSessionUser } from "@/server/auth/session";

export const metadata: Metadata = { title: "AI visibility settings" };

export default async function AiVisibilitySettingsPage() {
  const user = await requireSessionUser();
  const { config, custom } = await getAiVisibilityConfig();
  return <AiVisibilitySettings initial={config} custom={custom} canEdit={user.role === "admin" || user.role === "manager"} />;
}
