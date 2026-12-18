import type { FormSubmission, Lead, LeadSource, SubmissionField } from "@/lib/types";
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
  { pattern: /\bppc\b|\bcpc\b|paid|\bads?\b|advert/i, source: "Paid Search" },
  { pattern: /google|bing|search|seo|organic|duckduckgo|yahoo/i, source: "Organic Search" },
  { pattern: /referr|friend|colleague|word of mouth|recommend|client|partner/i, source: "Referral" },
  { pattern: /e-?mail|newsletter/i, source: "Email" },
  { pattern: /social|linkedin|facebook|instagram|twitter|\bx\b|tiktok|youtube|reddit/i, source: "Social" },
  { pattern: /conference|event|expo\b|trade ?show|webinar|meetup/i, source: "Event" },
  { pattern: /direct|already knew|returning/i, source: "Direct" },
];

/** Tracking fields a form may send about the visit (see src/server/submissions/priority-finder.ts), by label. */
const TRAFFIC_LABEL = {
  utmSource: /^utm[ _-]?source$/i,
  utmMedium: /^utm[ _-]?medium$/i,
  utmCampaign: /^utm[ _-]?campaign$/i,
  referrer: /^referr?er( url)?$/i,
  landingPage: /^landing[ _-]?page( url)?$/i,
};

/** A tracking field, not something the person wrote: "Referrer" is never their answer to "How did you find us?". */
const isTrafficLabel = (label: string) => /^utm[ _-]/i.test(label) || TRAFFIC_LABEL.referrer.test(label) || TRAFFIC_LABEL.landingPage.test(label);

/** What a tracking field holds when it knows nothing. */
const NO_VALUE = /^(unknown|none|\(none\)|\(not set\)|\(direct\)|null|undefined|n\/a)$/i;

/** The person's own answer to "How did you find us?", or null when the form does not ask. */
export function heardFromAnswer(fields: readonly SubmissionField[]): string | null {
  return fields.find((field) => HEARD_FROM_LABEL.test(field.label.trim()) && !isTrafficLabel(field.label.trim()))?.value ?? null;
}

export interface Traffic {
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  referrer: string | null;
  landingPage: string | null;
}

/** How the visitor reached the website, from the tracking fields the form sent. */
export function trafficOf(fields: readonly SubmissionField[]): Traffic {
  const value = (label: RegExp) => {
    const text = fields.find((field) => label.test(field.label.trim()))?.value.trim();
    return text && !NO_VALUE.test(text) ? text : null;
  };
  return {
    utmSource: value(TRAFFIC_LABEL.utmSource),
    utmMedium: value(TRAFFIC_LABEL.utmMedium),
    utmCampaign: value(TRAFFIC_LABEL.utmCampaign),
    referrer: value(TRAFFIC_LABEL.referrer),
    landingPage: value(TRAFFIC_LABEL.landingPage),
  };
}

/** An address's host without "www.", or null when it is not one ("unknown", "abc"). */
function hostOf(address: string): string | null {
  try {
    const host = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(address) ? address : `https://${address}`).hostname.toLowerCase();
    return host.includes(".") ? host.replace(/^www\./, "") : null;
  } catch {
    return null;
  }
}

/**
 * The channel a visit came through, from its UTM tags, else its referrer: a
 * search engine, an AI assistant or a social site by name, any other site as
 * Referral. A referrer on the form's own site is a click within the site, which
 * says nothing about how the visit began. Unknown when nothing tells.
 */
export function sourceForTraffic(traffic: Traffic, pageUrl: string | null): LeadSource {
  const tagged = sourceForAnswer([traffic.utmSource, traffic.utmMedium].filter(Boolean).join(" ") || null);
  // A bare "referral" medium names no site: the referrer says which.
  if (tagged !== "Unknown" && (traffic.utmSource || tagged !== "Referral")) return tagged;
  const host = traffic.referrer ? hostOf(traffic.referrer) : null;
  if (!host || host === (pageUrl ? hostOf(pageUrl) : null)) return "Unknown";
  const named = sourceForAnswer(host);
  return named === "Unknown" ? "Referral" : named;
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
  return fields.find((field) => WEBSITE_LABEL.test(field.label) && !isTrafficLabel(field.label.trim()))?.value ?? null;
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

export function submissionToLead(submission: FormSubmission): Lead {
  const heardFrom = heardFromAnswer(submission.fields);
  const traffic = trafficOf(submission.fields);
  // The person's own answer first; the tracking fields only when it says nothing we know.
  const answered = sourceForAnswer(heardFrom);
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
    attribution: {
      source: answered !== "Unknown" ? answered : sourceForTraffic(traffic, submission.pageUrl),
      heardFrom,
      medium: traffic.utmMedium,
      campaign: traffic.utmCampaign,
      landingPage: traffic.landingPage,
      referrer: traffic.referrer,
    },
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
