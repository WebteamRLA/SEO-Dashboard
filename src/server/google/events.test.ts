import { describe, expect, it } from "vitest";
import { eventLabel, eventsRequest, parseEvents } from "./events";

const WINDOW = {
  current: { from: "2026-11-01", to: "2026-11-29" },
  previous: { from: "2026-10-03", to: "2026-10-31" },
  days: 29,
};

const row = (dims: string[], metrics: number[]) => ({
  dimensionValues: dims.map((value) => ({ value })),
  metricValues: metrics.map((value) => ({ value: String(value) })),
});

describe("eventsRequest", () => {
  it("asks for events in both periods, key events by day, and pages with key events", () => {
    const { requests } = eventsRequest(WINDOW);
    expect(requests).toHaveLength(3);
    expect(requests[0]?.dateRanges).toHaveLength(2);
    expect(requests[2]?.metricFilter).toBeDefined();
  });

  it("counts all traffic unless a segment is chosen", () => {
    const { requests } = eventsRequest(WINDOW);
    expect(requests[0]).not.toHaveProperty("dimensionFilter");
    expect(JSON.stringify(requests)).not.toContain("sessionDefaultChannelGroup");
  });

  it("limits every report to the chosen segment's channels, keeping the Google Ads filter", () => {
    const { requests } = eventsRequest(WINDOW, "paid");
    for (const request of requests) {
      expect(JSON.stringify(request.dimensionFilter)).toContain("sessionDefaultChannelGroup");
      expect(JSON.stringify(request.dimensionFilter)).toContain("Paid Search");
    }
    expect(requests[1]?.dimensionFilter).toHaveProperty("andGroup");
    expect(JSON.stringify(requests[2]?.dimensionFilter)).toContain("ads_conversion_");
    expect(JSON.stringify(eventsRequest(WINDOW, "organic").requests[0]?.dimensionFilter)).toContain('"Organic Search"');
    expect(JSON.stringify(eventsRequest(WINDOW, "direct").requests[0]?.dimensionFilter)).toContain('"Direct"');
  });
});

describe("parseEvents", () => {
  const body = {
    reports: [
      {
        rows: [
          row(["page_view", "current"], [2466, 1457, 0]),
          row(["contact_page_form_submit", "current"], [16, 15, 16]),
          row(["contact_page_form_submit", "previous"], [20, 19, 20]),
          row(["ads_conversion_SUBMIT_LEAD_FORM_1", "current"], [13, 13, 13]),
          row(["video_start", "previous"], [4, 4, 0]),
        ],
      },
      { rows: [row(["20261102"], [3]), row(["20261101"], [2])] },
      { rows: [row(["/"], [13]), row(["(not set)"], [2]), row(["/contact-us/"], [9])] },
    ],
  };
  const data = parseEvents(body);

  it("totals each event per period and sorts by this period's count", () => {
    expect(data.events.map((event) => event.name)).toEqual([
      "page_view",
      "contact_page_form_submit",
      "ads_conversion_SUBMIT_LEAD_FORM_1",
      "video_start",
    ]);
    expect(data.events[1]).toMatchObject({ current: { count: 16, keyEvents: 16 }, previous: { count: 20 } });
  });

  it("counts each form submission once, leaving out the Google Ads copy", () => {
    expect(data.keyEventTotals).toEqual({ current: 16, previous: 20 });
  });

  it("filters the Google Ads copies out of the daily and page reports", () => {
    const { requests } = eventsRequest(WINDOW);
    expect(JSON.stringify(requests[1]?.dimensionFilter)).toContain("ads_conversion_");
    expect(JSON.stringify(requests[2]?.dimensionFilter)).toContain("ads_conversion_");
  });

  it("orders days by date and drops unknown pages", () => {
    expect(data.daily.map((day) => day.date)).toEqual(["2026-11-01", "2026-11-02"]);
    expect(data.pages.map((page) => page.path)).toEqual(["/", "/contact-us/"]);
  });

  it("copes with an empty answer", () => {
    expect(parseEvents(null)).toEqual({ events: [], keyEventTotals: { current: 0, previous: 0 }, daily: [], pages: [] });
  });
});

describe("eventLabel", () => {
  it("names known events plainly and spells out the rest", () => {
    expect(eventLabel("contact_page_form_submit")).toBe("Contact form submitted");
    expect(eventLabel("newsletter_signup")).toBe("Newsletter signup");
  });
});
