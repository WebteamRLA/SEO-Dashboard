import type { LeadSource } from "@/lib/types";

/**
 * Which visits a GA4 page counts, by GA4's default channel group. The URL holds
 * it as `?traffic=`; no value means all traffic.
 */
export const TRAFFIC_SEGMENTS = [
  { id: "all", label: "All traffic", phrase: "", channels: null, leadSources: null },
  { id: "organic", label: "Organic search", phrase: "from organic search", channels: ["Organic Search"], leadSources: ["Organic Search"] },
  { id: "direct", label: "Direct", phrase: "from direct visits", channels: ["Direct"], leadSources: ["Direct"] },
  {
    id: "paid",
    label: "Paid",
    phrase: "from paid ads",
    channels: ["Paid Search", "Paid Social", "Paid Shopping", "Paid Video", "Paid Other", "Display", "Cross-network"],
    leadSources: ["Paid Search"],
  },
] as const satisfies readonly {
  id: string;
  label: string;
  phrase: string;
  channels: readonly string[] | null;
  /** The lead sources the segment keeps on pages built from leads (Revenue), or null for all. */
  leadSources: readonly LeadSource[] | null;
}[];

export type TrafficSegment = (typeof TRAFFIC_SEGMENTS)[number]["id"];

export const TRAFFIC_PARAM = "traffic";

/** `?traffic=` as the page receives it; anything unknown is all traffic. */
export function parseTrafficSegment(value: string | string[] | undefined): TrafficSegment {
  const raw = Array.isArray(value) ? value[0] : value;
  return TRAFFIC_SEGMENTS.find((segment) => segment.id === raw)?.id ?? "all";
}

export function trafficSegmentLabel(segment: TrafficSegment): string {
  return TRAFFIC_SEGMENTS.find((entry) => entry.id === segment)?.label ?? "All traffic";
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

/** The lead sources a segment keeps, or null for all traffic. */
export function trafficSegmentLeadSources(segment: TrafficSegment): readonly LeadSource[] | null {
  return TRAFFIC_SEGMENTS.find((entry) => entry.id === segment)?.leadSources ?? null;
}
