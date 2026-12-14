import type { ReactNode } from "react";
import { formatDateTime } from "@/lib/format";
import type { VisitSource, VisitTouch } from "@/lib/types";

/** "/seo-services/", or "Home page" for "/". */
function pageLabel(path: string | null): string | null {
  if (!path) return null;
  return path === "/" ? "Home page" : path;
}

/** "ChatGPT · chatgpt.com" when the website's address says more than the name. */
function touchLabel(touch: VisitTouch): string {
  return touch.referrer && touch.referrer !== touch.name ? `${touch.name} · ${touch.referrer}` : touch.name;
}

function campaignLabel(touch: VisitTouch): string | null {
  const parts = [touch.utmCampaign, touch.utmSource && touch.utmMedium ? `${touch.utmSource} / ${touch.utmMedium}` : touch.utmSource ?? touch.utmMedium];
  return parts.filter(Boolean).join(" · ") || null;
}

/**
 * How the person reached the website, as detected by the website itself, for
 * a lead's or a submission's details. The first visit is how they found RLA;
 * the latest is what brought them back to send the form, shown only when it differs.
 */
export function visitSourceItems(visit: VisitSource | null | undefined): { label: string; value: ReactNode }[] {
  if (!visit) {
    return [{ label: "Detected source", value: <span className="text-ink-quiet">Not detected for this entry</span> }];
  }
  const { first, last } = visit;
  const sameVisit = first.at === last.at && first.name === last.name;
  const items: { label: string; value: ReactNode }[] = [
    { label: "First visit from", value: touchLabel(first) },
    { label: "First visit", value: first.at ? formatDateTime(first.at) : null },
    { label: "Landing page", value: pageLabel(first.landingPage) },
  ];
  const campaign = campaignLabel(first);
  if (campaign) items.push({ label: "Campaign", value: campaign });
  if (!sameVisit) {
    items.push({ label: "Latest visit from", value: touchLabel(last) });
    items.push({ label: "Latest visit", value: last.at ? formatDateTime(last.at) : null });
    if (last.landingPage !== first.landingPage) items.push({ label: "Latest landing page", value: pageLabel(last.landingPage) });
    const lastCampaign = campaignLabel(last);
    if (lastCampaign && lastCampaign !== campaign) items.push({ label: "Latest campaign", value: lastCampaign });
  }
  return items;
}
