import { describe, expect, it } from "vitest";
import type { FormSubmission } from "@/lib/types";
import { heardFromAnswer, sourceForAnswer, sourceForTraffic, submissionToLead, trafficOf } from "./submission-lead";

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
    ["google cpc", "Paid Search"],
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

  it("never takes a tracking field for the person's answer", () => {
    expect(heardFromAnswer([{ label: "Referrer", value: "https://chatgpt.com/" }])).toBeNull();
    const fields = [
      { label: "Referrer", value: "unknown" },
      { label: "How did you find us?", value: "LinkedIn" },
    ];
    expect(heardFromAnswer(fields)).toBe("LinkedIn");
  });
});

describe("trafficOf", () => {
  it("reads the tracking fields by label, whatever their spelling, and skips empty values", () => {
    expect(
      trafficOf([
        { label: "UTM Source", value: "google" },
        { label: "Utm medium", value: "cpc" },
        { label: "utm_campaign", value: "brand" },
        { label: "Referrer", value: "unknown" },
        { label: "Landing Page", value: "https://example.com/pricing/" },
      ]),
    ).toEqual({ utmSource: "google", utmMedium: "cpc", utmCampaign: "brand", referrer: null, landingPage: "https://example.com/pricing/" });
  });
});

describe("sourceForTraffic", () => {
  const PAGE = "https://example.com/saas-growth/";
  const none = { utmSource: null, utmMedium: null, utmCampaign: null, referrer: null, landingPage: null };
  it.each([
    [{ utmSource: "google", utmMedium: "cpc" }, "Paid Search"],
    [{ utmSource: "google", utmMedium: "organic" }, "Organic Search"],
    [{ utmSource: "chatgpt.com", utmMedium: "referral" }, "AI Search"],
    [{ utmSource: "newsletter" }, "Email"],
    [{ utmSource: "clutch", utmMedium: "referral" }, "Referral"],
    [{ utmMedium: "referral", referrer: "https://chatgpt.com/" }, "AI Search"],
    [{ utmMedium: "referral" }, "Unknown"],
    [{ utmMedium: "email" }, "Email"],
    [{ referrer: "https://www.google.com/" }, "Organic Search"],
    [{ referrer: "https://gemini.google.com/" }, "AI Search"],
    [{ referrer: "www.perplexity.ai" }, "AI Search"],
    [{ referrer: "https://l.facebook.com/" }, "Social"],
    [{ referrer: "https://clutch.co/profile/x" }, "Referral"],
    [{ utmSource: "spring-sale", referrer: "https://www.bing.com/" }, "Organic Search"],
    [{ referrer: "https://www.example.com/blog/" }, "Unknown"],
    [{ referrer: "not an address" }, "Unknown"],
    [{}, "Unknown"],
  ] as const)("%o → %s", (traffic, source) => {
    expect(sourceForTraffic({ ...none, ...traffic }, PAGE)).toBe(source);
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

  it("takes the source from the visit when the person gave no answer, and keeps the tracking details", () => {
    const lead = submissionToLead({
      ...SUBMISSION,
      pageUrl: "https://example.com/saas-growth/",
      fields: [
        { label: "Full Name", value: "Ada Example" },
        { label: "Referrer", value: "https://chatgpt.com/" },
        { label: "Landing Page", value: "https://example.com/blog/ai-seo/" },
        { label: "UTM Medium", value: "referral" },
        { label: "UTM Campaign", value: "spring" },
      ],
    });
    expect(lead.attribution).toEqual({
      source: "AI Search",
      heardFrom: null,
      medium: "referral",
      campaign: "spring",
      landingPage: "https://example.com/blog/ai-seo/",
      referrer: "https://chatgpt.com/",
    });
  });

  it("keeps the person's own answer over the visit's tracking", () => {
    const fields = [...SUBMISSION.fields, { label: "Referrer", value: "https://www.linkedin.com/" }];
    expect(submissionToLead({ ...SUBMISSION, fields }).attribution).toMatchObject({ source: "Organic Search", heardFrom: "Google Search" });
  });

  it("does not take a tracking address for the company's website", () => {
    const fields = [
      { label: "Referrer URL", value: "https://clutch.co/" },
      { label: "Company Website", value: "https://example.org/" },
    ];
    expect(submissionToLead({ ...SUBMISSION, fields }).company).toBe("Example");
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
