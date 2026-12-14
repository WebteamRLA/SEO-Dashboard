import type { FormSubmission, Lead, LeadAttribution, LeadSource, SubmissionField, VisitSource } from "@/lib/types";
import { leadColumn } from "./lead-columns";
import { websiteName } from "./website-name";

/**
 * A website submission tagged as a lead, as a lead. Pure, so it is unit-tested.
 * A lead's stage follows its column on the Leads board.
 */

/** The answer that says how the person found RLA, by its label. */
const HEARD_FROM_LABEL = /how did you (find|hear)|heard (about|of)|find us|found us|hear about|referr|lead source|^source$/i;

/** Answers as the dashboard's lead sources. The first match wins. */
const SOURCE_PATTERNS: { pattern: RegExp; source: LeadSource }[] = [
  { pattern: /chat ?gpt|openai|perplexity|gemini|copilot|claude|\bai\b/i, source: "AI Search" },
  { pattern: /\bppc\b|paid|\bads?\b|advert/i, source: "Paid Search" },
  { pattern: /google|bing|search|seo|organic|duckduckgo|yahoo/i, source: "Organic Search" },
  { pattern: /referr|friend|colleague|word of mouth|recommend|client|partner/i, source: "Referral" },
  { pattern: /e-?mail|newsletter/i, source: "Email" },
  { pattern: /social|linkedin|facebook|instagram|twitter|\bx\b|tiktok|youtube|reddit/i, source: "Social" },
  { pattern: /conference|event|expo\b|trade ?show|webinar|meetup/i, source: "Event" },
  { pattern: /direct|already knew|returning/i, source: "Direct" },
];

/** The person's own answer to "How did you find us?", or null when the form does not ask. */
export function heardFromAnswer(fields: readonly SubmissionField[]): string | null {
  return fields.find((field) => HEARD_FROM_LABEL.test(field.label.trim()))?.value ?? null;
}

/** A free-text answer ("Google Search", "ChatGPT", "A friend") as a lead source. */
export function sourceForAnswer(answer: string | null): LeadSource {
  if (!answer) return "Unknown";
  return SOURCE_PATTERNS.find((entry) => entry.pattern.test(answer))?.source ?? "Unknown";
}

const COMPANY_LABEL = /company|business|organi[sz]ation|brand/i;
const WEBSITE_LABEL = /website|site url|\burl\b|domain/i;

/** The person's website, from an answer labelled as one. */
export function websiteAnswer(fields: readonly SubmissionField[]): string | null {
  return fields.find((field) => WEBSITE_LABEL.test(field.label))?.value ?? null;
}

/**
 * The company, from an answer labelled as one. "Company website" asks for an
 * address, not a name: without a company name, the name is taken from it.
 */
function companyAnswer(fields: readonly SubmissionField[]): string | null {
  const company = fields.find((field) => COMPANY_LABEL.test(field.label) && !WEBSITE_LABEL.test(field.label))?.value;
  // Some people type their address as the company name.
  if (company) return /^(https?:\/\/|www\.)/i.test(company.trim()) ? (websiteName(company) ?? company) : company;
  const website = websiteAnswer(fields);
  return website ? websiteName(website) : null;
}

/**
 * The lead's channel: the person's own answer when it names one, otherwise
 * where the website saw their first visit come from. The tracking details are
 * the first visit's, as that is how they found RLA.
 */
export function attributionOf(heardFrom: string | null, visit: VisitSource | null): LeadAttribution {
  const answered = sourceForAnswer(heardFrom);
  const first = visit?.first ?? null;
  return {
    source: answered !== "Unknown" || !first ? answered : first.group,
    heardFrom,
    medium: first?.utmMedium ?? null,
    campaign: first?.utmCampaign ?? null,
    landingPage: first?.landingPage ?? null,
    referrer: first?.referrer ?? null,
    visit,
  };
}

export function submissionToLead(submission: FormSubmission): Lead {
  const heardFrom = heardFromAnswer(submission.fields);
  const company = companyAnswer(submission.fields);
  const column = leadColumn(submission.leadColumn);
  return {
    id: submission.id,
    origin: "website-form",
    name: submission.name ?? company ?? submission.email ?? "No name given",
    email: submission.email,
    phone: submission.phone,
    company,
    message: submission.message,
    formName: submission.formName,
    pageUrl: submission.pageUrl,
    submittedAt: submission.submittedAt,
    attribution: attributionOf(heardFrom, submission.visitSource ?? null),
    stage: submission.spam ? "spam" : column.stage,
    dealValue: null,
    pipelineNote: null,
    wonOn: null,
    payments: [],
    assigneeId: null,
    spamFilteredBy: null,
    notes: [],
    activity: [],
    submission: {
      fields: submission.fields,
      taggedBy: submission.leadTaggedBy,
      taggedAt: submission.leadTaggedAt,
      columnId: column.id,
      teamworkTaskId: submission.teamworkTaskId,
      // The card's address needs the Teamwork site, which the server adds.
      teamworkUrl: null,
    },
  };
}
