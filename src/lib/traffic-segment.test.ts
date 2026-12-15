import { describe, expect, it } from "vitest";
import { parseTrafficSegment, REVENUE_TRAFFIC_OPTIONS, trafficSegmentChannels, trafficSegmentLabel, trafficSegmentPhrase } from "./traffic-segment";

describe("parseTrafficSegment", () => {
  it("reads a known segment and treats anything else as all traffic", () => {
    expect(parseTrafficSegment("organic")).toBe("organic");
    expect(parseTrafficSegment(["paid", "direct"])).toBe("paid");
    expect(parseTrafficSegment(undefined)).toBe("all");
    expect(parseTrafficSegment("referral")).toBe("all");
  });

  it("reads only what the page offers, in the page's words", () => {
    expect(parseTrafficSegment(undefined, REVENUE_TRAFFIC_OPTIONS)).toBe("organic");
    expect(parseTrafficSegment("all", REVENUE_TRAFFIC_OPTIONS)).toBe("organic");
    expect(trafficSegmentLabel("organic", REVENUE_TRAFFIC_OPTIONS)).toBe("Organic traffic");
    expect(trafficSegmentLabel("organic")).toBe("Organic search");
  });

  it("keeps every channel for all traffic and phrases the others", () => {
    expect(trafficSegmentChannels("all")).toBeNull();
    expect(trafficSegmentPhrase("all")).toBe("");
    expect(trafficSegmentPhrase("direct")).toBe(" from direct visits");
  });
});
