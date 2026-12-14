import { describe, expect, it } from "vitest";
import { parseTrafficSegment, trafficSegmentChannels, trafficSegmentPhrase } from "./traffic-segment";

describe("parseTrafficSegment", () => {
  it("reads a known segment and treats anything else as all traffic", () => {
    expect(parseTrafficSegment("organic")).toBe("organic");
    expect(parseTrafficSegment(["paid", "direct"])).toBe("paid");
    expect(parseTrafficSegment(undefined)).toBe("all");
    expect(parseTrafficSegment("referral")).toBe("all");
  });

  it("keeps every channel for all traffic and phrases the others", () => {
    expect(trafficSegmentChannels("all")).toBeNull();
    expect(trafficSegmentPhrase("all")).toBe("");
    expect(trafficSegmentPhrase("direct")).toBe(" from direct visits");
  });
});
