import type { Metadata } from "next";
import { TeamworkConnectionPage } from "@/features/settings/teamwork-connection-page";
import { getTeamworkSettings } from "@/lib/data/teamwork-connection";

export const metadata: Metadata = { title: "Teamwork" };

export default async function TeamworkSettingsPage() {
  return <TeamworkConnectionPage settings={await getTeamworkSettings()} />;
}
