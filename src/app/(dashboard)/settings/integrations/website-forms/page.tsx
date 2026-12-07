import type { Metadata } from "next";
import { FormsConnectionPage } from "@/features/settings/forms-connection-page";
import { getFormsSettings } from "@/lib/data/forms-connection";

export const metadata: Metadata = { title: "Website forms" };

export default async function WebsiteFormsSettingsPage() {
  return <FormsConnectionPage settings={await getFormsSettings()} />;
}
