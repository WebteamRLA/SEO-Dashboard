/**
 * Which visits a GA4 page counts, by GA4's default channel group. The URL holds
 * it as `?traffic=`; no value means all traffic.
 */
export const TRAFFIC_SEGMENTS = [
  { id: "all", label: "All traffic", phrase: "", channels: null },
  { id: "organic", label: "Organic search", phrase: "from organic search", channels: ["Organic Search"] },
  { id: "direct", label: "Direct", phrase: "from direct visits", channels: ["Direct"] },
  {
    id: "paid",
    label: "Paid",
    phrase: "from paid ads",
    channels: ["Paid Search", "Paid Social", "Paid Shopping", "Paid Video", "Paid Other", "Display", "Cross-network"],
  },
] as const satisfies readonly { id: string; label: string; phrase: string; channels: readonly string[] | null }[];

export type TrafficSegment = (typeof TRAFFIC_SEGMENTS)[number]["id"];

/** A choice in the traffic filter, as a page words it. */
export interface TrafficOption {
  id: TrafficSegment;
  label: string;
}

export const TRAFFIC_PARAM = "traffic";

/**
 * `?traffic=` as the page receives it; anything unknown, or a segment the page
 * does not offer, is the first one it does (all traffic, unless the page says otherwise).
 */
export function parseTrafficSegment(value: string | string[] | undefined, offered: readonly TrafficOption[] = TRAFFIC_SEGMENTS): TrafficSegment {
  const raw = Array.isArray(value) ? value[0] : value;
  return offered.find((entry) => entry.id === raw)?.id ?? offered[0]?.id ?? "all";
}

/** Revenue only shows organic. Organic here is wider than GA4's: search engines and AI tools, by the client's lead. */
export const REVENUE_TRAFFIC_OPTIONS: readonly TrafficOption[] = [
  { id: "organic", label: "Organic traffic" },
];

export function trafficSegmentLabel(segment: TrafficSegment, offered: readonly TrafficOption[] = TRAFFIC_SEGMENTS): string {
  return offered.find((entry) => entry.id === segment)?.label ?? "All traffic";
}

/** " from organic search" for use in a sentence; empty for all traffic. */
export function trafficSegmentPhrase(segment: TrafficSegment): string {
  const phrase = TRAFFIC_SEGMENTS.find((entry) => entry.id === segment)?.phrase ?? "";
  return phrase ? ` ${phrase}` : "";
}

/** The GA4 channel groups a segment keeps, or null for all traffic. */
export function trafficSegmentChannels(segment: TrafficSegment): readonly string[] | null {
  return TRAFFIC_SEGMENTS.find((entry) => entry.id === segment)?.channels ?? null;
}
