import type { Metadata } from "next";
import { GoogleConnectionPage } from "@/features/settings/google-connection-page";
import { getGoogleSourceSettings } from "@/lib/data/google-connections";

export const metadata: Metadata = { title: "Search Console" };

export default async function SearchConsoleSettingsPage() {
  return <GoogleConnectionPage source="search-console" settings={await getGoogleSourceSettings("search-console")} />;
}
