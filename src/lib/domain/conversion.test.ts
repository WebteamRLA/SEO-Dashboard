import { describe, expect, it } from "vitest";
import type { FormSubmission } from "@/lib/types";
import { conversionFor, percentOf, waitingLeads } from "./conversion";

const NOVEMBER = { from: "2026-11-01", to: "2026-11-30" };

function submission(id: string, overrides: Partial<FormSubmission> = {}): FormSubmission {
  return {
    id,
    formName: "Contact Us Form",
    source: "fluent-forms",
    submittedAt: "2026-11-10T12:00:00.000Z",
    spam: false,
    name: id,
    email: null,
    phone: null,
    message: null,
    pageUrl: null,
    fields: [],
    isLead: false,
    leadTaggedAt: null,
    leadTaggedBy: null,
    leadColumn: "backlog",
    teamworkTaskId: null,
    ...overrides,
  };
}

describe("conversionFor", () => {
  const data = conversionFor(
    [
      submission("plain"),
      submission("spam", { spam: true }),
      submission("backlog", { isLead: true }),
      submission("call", { isLead: true, leadColumn: "scheduled-call" }),
      submission("quote", { isLead: true, leadColumn: "sent-quote" }),
      submission("won", { isLead: true, leadColumn: "won" }),
      submission("lost", { isLead: true, leadColumn: "lost" }),
      submission("october", { isLead: true, leadColumn: "won", submittedAt: "2026-10-31T12:00:00.000Z" }),
    ],
    NOVEMBER,
  );

  it("counts the period's submissions, leaving out spam and other months", () => {
    expect(data).toMatchObject({ submissions: 6, spam: 1, leads: 5, inProgress: 2, won: 1, lost: 1 });
  });

  it("counts how far submissions got, each step within the one before", () => {
    expect(data.steps.map((step) => [step.id, step.count])).toEqual([
      ["submissions", 6],
      ["leads", 5],
      ["contacted", 4],
      ["quoted", 2],
      ["won", 1],
    ]);
  });

  it("splits submissions, leads and won deals by how people found the site", () => {
    const byAnswer = conversionFor(
      [
        submission("g1", { fields: [{ label: "How did you find us?", value: "Google search" }], isLead: true, leadColumn: "won" }),
        submission("g2", { fields: [{ label: "How did you find us?", value: "Google" }] }),
        submission("none"),
      ],
      NOVEMBER,
    ).bySource;
    expect(byAnswer[0]).toMatchObject({ submissions: 2, leads: 1, won: 1 });
    expect(byAnswer[1]).toMatchObject({ source: "Unknown", submissions: 1, leads: 0 });
  });

  it("lists the board columns that hold leads, in board order", () => {
    expect(data.stages.map((stage) => [stage.column.id, stage.count])).toEqual([
      ["backlog", 1],
      ["scheduled-call", 1],
      ["sent-quote", 1],
      ["won", 1],
      ["lost", 1],
    ]);
  });
});

describe("percentOf", () => {
  it("rounds to a whole percent and has no answer for zero", () => {
    expect(percentOf(1, 3)).toBe(33);
    expect(percentOf(0, 0)).toBeNull();
  });
});

describe("waitingLeads", () => {
  it("lists leads in Backlog or First Contact for three days or more, longest first", () => {
    const waiting = waitingLeads(
      [
        submission("fresh", { isLead: true, leadTaggedAt: "2026-11-29T10:00:00.000Z" }),
        submission("old", { isLead: true, leadTaggedAt: "2026-11-20T10:00:00.000Z" }),
        submission("older", { isLead: true, leadTaggedAt: "2026-11-10T10:00:00.000Z" }),
        submission("first", { isLead: true, leadColumn: "first-contact", leadTaggedAt: "2026-11-05T10:00:00.000Z" }),
        submission("moved", { isLead: true, leadColumn: "scheduled-call", leadTaggedAt: "2026-11-01T10:00:00.000Z" }),
        submission("not-a-lead", { submittedAt: "2026-11-01T10:00:00.000Z" }),
      ],
      "2026-12-01",
    );
    expect(waiting.map((lead) => [lead.id, lead.days])).toEqual([
      ["first", 26],
      ["older", 21],
      ["old", 11],
    ]);
  });
});
