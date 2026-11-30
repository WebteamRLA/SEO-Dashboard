import { describe, expect, it } from "vitest";
import type { FormSubmission } from "@/lib/types";
import { submissionToLead } from "./submission-lead";
import {
  columnIdForStage,
  leadCardDescription,
  leadCardTitle,
  SOURCE_TAG,
  stageIdForColumn,
  type TeamworkStage,
} from "./teamwork-lead-card";

// The live board's columns (workflow 69478), as Teamwork names them.
const STAGES: TeamworkStage[] = [
  { id: 436211, name: "First Contact" },
  { id: 436212, name: "Scheduled Call" },
  { id: 436939, name: "Analysis" },
  { id: 436213, name: "Sent Quote" },
  { id: 436217, name: "WON" },
  { id: 436218, name: "LOST" },
  { id: 436220, name: "Follow Up Every Few Months" },
];

// Made-up people only: this repository is public.
const SUBMISSION: FormSubmission = {
  id: "sub-1",
  formName: "Contact Us Form",
  submittedAt: "2026-11-29T21:57:08.055Z",
  spam: false,
  name: "Ada Example",
  email: "ada@example.com",
  phone: null,
  message: "We need a new site.",
  pageUrl: "https://example.com/contact-us/",
  fields: [
    { label: "Name", value: "Ada Example" },
    { label: "Company", value: "Example Co" },
    { label: "Website", value: "example.co" },
    { label: "How did you find us", value: "ChatGPT" },
  ],
  isLead: true,
  leadTaggedAt: null,
  leadTaggedBy: null,
  leadColumn: "backlog",
  teamworkTaskId: null,
};

describe("column ↔ stage", () => {
  it("maps Backlog to Teamwork's stage 0 both ways", () => {
    expect(stageIdForColumn("backlog", STAGES)).toBe(0);
    expect(columnIdForStage(0, STAGES)).toBe("backlog");
  });

  it("matches the other columns by name, ignoring case", () => {
    expect(stageIdForColumn("first-contact", STAGES)).toBe(436211);
    expect(stageIdForColumn("won", STAGES)).toBe(436217);
    expect(columnIdForStage(436939, STAGES)).toBe("analysis");
    expect(columnIdForStage(436220, STAGES)).toBe("follow-up-later");
  });

  it("returns null for a column one side does not have", () => {
    expect(stageIdForColumn("sent-proposal", STAGES)).toBeNull();
    expect(columnIdForStage(999, STAGES)).toBeNull();
  });
});

describe("the Teamwork card", () => {
  const lead = submissionToLead(SUBMISSION);

  it("is titled by the company, and tagged by source", () => {
    expect(leadCardTitle(lead)).toBe("Example Co");
    expect(SOURCE_TAG[lead.attribution.source]).toBe("Organic (AI)");
  });

  it("uses the team's description template, then every answer", () => {
    const text = leadCardDescription(lead);
    expect(text.split("\n").slice(0, 5)).toEqual([
      "Source: ChatGPT",
      "Contact Name: Ada Example",
      "Contact Email: ada@example.com",
      "Website: example.co",
      "Notes: We need a new site.",
    ]);
    expect(text).toContain("Form answers:\nName: Ada Example");
  });
});
