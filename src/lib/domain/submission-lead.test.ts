import { describe, expect, it } from "vitest";
import type { FormSubmission } from "@/lib/types";
import { attributionOf, heardFromAnswer, sourceForAnswer, submissionToLead } from "./submission-lead";
import { parseVisitSource } from "./visit-source-cookie";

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
    { label: "How did you find us", value: "Google Search" },
  ],
  isLead: true,
  leadTaggedAt: "2026-11-30T08:00:00.000Z",
  leadTaggedBy: "Raihan",
  leadColumn: "backlog",
  teamworkTaskId: null,
};

describe("sourceForAnswer", () => {
  it.each([
    ["Google Search", "Organic Search"],
    ["ChatGPT", "AI Search"],
    ["Asked an AI assistant", "AI Search"],
    ["A friend recommended you", "Referral"],
    ["LinkedIn", "Social"],
    ["Newsletter", "Email"],
    ["Trade show", "Event"],
    ["Google Ads", "Paid Search"],
    ["Facebook ads", "Paid Search"],
    ["Something else", "Unknown"],
    [null, "Unknown"],
  ] as const)("%s → %s", (answer, source) => {
    expect(sourceForAnswer(answer)).toBe(source);
  });
});

describe("heardFromAnswer", () => {
  it("finds the answer by its label", () => {
    expect(heardFromAnswer(SUBMISSION.fields)).toBe("Google Search");
    expect(heardFromAnswer([{ label: "How did you hear about us?", value: "Podcast" }])).toBe("Podcast");
  });

  it("is null when the form does not ask", () => {
    expect(heardFromAnswer([{ label: "Dropdown 1", value: "Google Search" }])).toBeNull();
  });
});

describe("submissionToLead", () => {
  it("maps a tagged submission to a New lead with its answers", () => {
    const lead = submissionToLead(SUBMISSION);
    expect(lead).toMatchObject({
      id: "sub-1",
      origin: "website-form",
      name: "Ada Example",
      company: "Example Co",
      formName: "Contact Us Form",
      stage: "new",
      attribution: { source: "Organic Search", heardFrom: "Google Search" },
      submission: { taggedBy: "Raihan" },
    });
    expect(lead.submission?.fields).toHaveLength(3);
  });

  it("takes its stage from its board column", () => {
    expect(submissionToLead({ ...SUBMISSION, leadColumn: "sent-quote" })).toMatchObject({
      stage: "proposal",
      submission: { columnId: "sent-quote" },
    });
    expect(submissionToLead({ ...SUBMISSION, leadColumn: "won" }).stage).toBe("won");
    expect(submissionToLead({ ...SUBMISSION, leadColumn: "gone" }).submission?.columnId).toBe("backlog");
  });

  it("names a lead without a name by its company, then email", () => {
    expect(submissionToLead({ ...SUBMISSION, name: null }).name).toBe("Example Co");
    expect(submissionToLead({ ...SUBMISSION, name: null, fields: [] }).name).toBe("ada@example.com");
  });
});

describe("attributionOf", () => {
  const visit = parseVisitSource({
    v: 1,
    first: { src: "chatgpt.com", med: "", cmp: "", ref: "chatgpt.com", page: "/saas-seo/", at: "2026-12-01T10:00:00Z" },
    last: { src: "google", med: "cpc", cmp: "brand", click: "google", page: "/contact/", at: "2026-12-09T10:00:00Z" },
  });

  it("uses the person's own answer when it names a channel", () => {
    expect(attributionOf("A friend told me", visit)).toMatchObject({ source: "Referral", heardFrom: "A friend told me", landingPage: "/saas-seo/" });
  });

  it("uses the first detected visit when there is no answer, or it names no channel", () => {
    expect(attributionOf(null, visit)).toMatchObject({ source: "AI Search", landingPage: "/saas-seo/", referrer: "chatgpt.com", visit });
    expect(attributionOf("Other", visit).source).toBe("AI Search");
  });

  it("stays as before without a detected visit", () => {
    expect(attributionOf("Perplexity", null)).toEqual({
      source: "AI Search",
      heardFrom: "Perplexity",
      medium: null,
      campaign: null,
      landingPage: null,
      referrer: null,
      visit: null,
    });
    expect(attributionOf(null, null).source).toBe("Unknown");
  });
});
