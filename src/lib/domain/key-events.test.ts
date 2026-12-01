import { describe, expect, it } from "vitest";
import type { SiteEvent } from "@/server/google/events";
import { defaultKeyEvents, keyEventRows, parseKeyEvents } from "./key-events";

const event = (name: string, count: number, keyEvents = 0, previous = 0): SiteEvent => ({
  name,
  current: { count, people: count, keyEvents },
  previous: { count: previous, people: previous, keyEvents: 0 },
});

const EVENTS = [
  event("page_view", 2534),
  event("contact_page_form_submit", 19, 19, 25),
  event("ads_conversion_SUBMIT_LEAD_FORM_1", 14, 14),
  event("outbound_link_click", 17),
];

describe("key events", () => {
  it("starts from GA4's own key events, without the Google Ads copies", () => {
    expect(defaultKeyEvents(EVENTS)).toEqual(["contact_page_form_submit"]);
  });

  it("keeps only well-formed, unique event names", () => {
    expect(parseKeyEvents(["click", "click", "bad name", 3, "outbound_link_click"])).toEqual(["click", "outbound_link_click"]);
    expect(parseKeyEvents("click")).toBeNull();
  });

  it("counts the chosen events, most first, with 0 for one not sent", () => {
    expect(keyEventRows(EVENTS, ["outbound_link_click", "contact_page_form_submit", "phone_click"])).toEqual([
      { name: "contact_page_form_submit", current: 19, previous: 25 },
      { name: "outbound_link_click", current: 17, previous: 0 },
      { name: "phone_click", current: 0, previous: 0 },
    ]);
  });
});
