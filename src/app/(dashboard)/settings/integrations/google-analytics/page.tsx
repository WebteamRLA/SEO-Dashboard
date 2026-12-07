import type { Metadata } from "next";
import { GoogleConnectionPage } from "@/features/settings/google-connection-page";
import { getGoogleSourceSettings } from "@/lib/data/google-connections";

export const metadata: Metadata = { title: "Google Analytics" };

export default async function GoogleAnalyticsSettingsPage() {
  return <GoogleConnectionPage source="analytics" settings={await getGoogleSourceSettings("analytics")} />;
}
