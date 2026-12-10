import { describe, expect, it } from "vitest";
import type { FormSubmission } from "@/lib/types";
import { submissionToLead } from "./submission-lead";
import {
  columnIdForStage,
  leadCardAssigneeId,
  leadCardDescription,
  leadCardTask,
  leadCardTitle,
  SOURCE_TAG,
  sourceForTags,
  stageIdForColumn,
  teamworkCardIdOf,
  teamworkCardToLead,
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
  source: "fluent-forms",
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
    { label: "How did you find us?", value: "ChatGPT" },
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
    expect(text).toContain("\nHow did you find us? ChatGPT");
  });
});

describe("the card's title", () => {
  const titleFor = (fields: FormSubmission["fields"]) => leadCardTitle(submissionToLead({ ...SUBMISSION, fields }));
  const website = { label: "Company Website", value: "https://rightleftagency.com/" };

  it("is the website's name when the form asks for a website but no company name", () => {
    expect(titleFor([website])).toBe("Rightleftagency");
    expect(leadCardDescription(submissionToLead({ ...SUBMISSION, fields: [website] }))).toContain("Website: https://rightleftagency.com/");
  });

  it("is the company name when both are given, whatever their order", () => {
    expect(titleFor([website, { label: "Company name", value: "Right Left Agency" }])).toBe("Right Left Agency");
  });

  it("turns an address typed as the company name into a name", () => {
    expect(titleFor([{ label: "Company name", value: "https://example.com" }])).toBe("Example");
  });

  it("is the person when the website is not an address", () => {
    expect(titleFor([{ label: "Company Website", value: "none yet" }])).toBe("Ada Example");
  });
});

describe("leadCardTask", () => {
  const lead = submissionToLead(SUBMISSION);

  it("is high priority, starts and is due today, and is assigned", () => {
    expect(leadCardTask(lead, { tagId: 7, assigneeId: 12, today: "2026-12-10" })).toMatchObject({
      name: "Example Co",
      priority: "high",
      startAt: "2026-12-10",
      dueAt: "2026-12-10",
      assignees: { userIds: [12] },
      tagIds: [7],
    });
  });

  it("leaves out an assignee and a tag Teamwork does not have", () => {
    const task = leadCardTask(lead, { tagId: null, assigneeId: null, today: "2026-12-10" });
    expect(task).not.toHaveProperty("assignees");
    expect(task).not.toHaveProperty("tagIds");
  });

  it("finds the assignee by name", () => {
    expect(leadCardAssigneeId([{ id: 1, firstName: "Ada", lastName: "Example" }, { id: 2, firstName: "Courtney", lastName: "Wasserburger " }])).toBe(2);
    expect(leadCardAssigneeId([{ id: 1, firstName: "Courtney", lastName: null }])).toBeNull();
  });
});

describe("teamworkCardToLead", () => {
  const card = {
    id: 4321,
    name: "Custom Signs",
    description: "<p>Source: Referral</p><p>Contact Name: Jo Smith</p><p>Contact Email: jo@customsigns.com</p><p>Website: customsigns.com</p><p>Notes: Wants a quote</p>",
    tagNames: ["Referral"],
    owners: ["Courtney Wasserburger"],
    createdAt: "2026-10-05T10:00:00Z",
    startDate: "2026-10-05",
    dueDate: "2027-01-04",
    columnId: "first-contact",
  };

  it("makes a lead from a card made by hand, with its tag as the source", () => {
    const lead = teamworkCardToLead(card, "https://x.teamwork.com/app/tasks/4321");
    expect(lead).toMatchObject({
      id: "tw-4321",
      origin: "teamwork",
      name: "Custom Signs",
      email: "jo@customsigns.com",
      message: "Wants a quote",
      submittedAt: "2026-10-05T10:00:00Z",
      stage: "new",
      attribution: { source: "Referral", heardFrom: "Referral" },
      submission: { columnId: "first-contact", teamworkTaskId: 4321, teamworkUrl: "https://x.teamwork.com/app/tasks/4321" },
    });
    expect(lead.submission?.fields.map((field) => field.label)).toContain("Owner");
  });

  it("reads an email written as a link", () => {
    const lead = teamworkCardToLead({ ...card, description: "Contact Email: [j.beaz@traceair.net](mailto:j.beaz@traceair.net)" }, null);
    expect(lead.email).toBe("j.beaz@traceair.net");
  });

  it("reads hand-made tags and copes with no tag", () => {
    expect(sourceForTags(["Client Referral/Upsell"]).source).toBe("Referral");
    expect(sourceForTags(["Organic (AI)"]).source).toBe("AI Search");
    expect(sourceForTags([])).toEqual({ source: "Unknown", tag: null });
  });

  it("finds the card id in a dashboard lead id", () => {
    expect(teamworkCardIdOf("tw-4321")).toBe(4321);
    expect(teamworkCardIdOf("d3084a1d-c3b4")).toBeNull();
  });
});
