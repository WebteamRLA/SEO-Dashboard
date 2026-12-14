import type { ISODateTime } from "./common";
import type { LeadSource } from "./leads";

/** One answer on a website form, labelled as the form labels it. */
export interface SubmissionField {
  label: string;
  value: string;
}

/**
 * One arrival on the website, as the website's visit-source script recorded it
 * and the dashboard named it (src/lib/domain/visit-source.ts).
 */
export interface VisitTouch {
  /** Where the visitor came from: "Google Search", "ChatGPT", "Clutch", "Direct", or a website's address. */
  name: string;
  /** The channel it counts under, as for leads: "AI Search", "Organic Search", "Social"… */
  group: LeadSource;
  /** The page they arrived on, as a path. */
  landingPage: string | null;
  /** The website that sent them, by its address. */
  referrer: string | null;
  /** The link's utm_source, utm_medium and utm_campaign, as tagged. */
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  /** When they arrived, by the visitor's clock. */
  at: ISODateTime | null;
}

/** How a person who sent a form reached the website: their first visit, and the latest visit from somewhere. */
export interface VisitSource {
  first: VisitTouch;
  last: VisitTouch;
}

/** The form plugin that sent an entry. "other" for entries from anywhere else, such as an import. */
export type SubmissionSource = "fluent-forms" | "elementor" | "custom-html" | "priority-finder" | "other";

/** One entry from any form on the website: contact, quote, newsletter, and so on. */
export interface FormSubmission {
  id: string;
  /** The form's name on the website, e.g. "Contact Us". */
  formName: string;
  /** The form plugin that sent it. */
  source: SubmissionSource;
  submittedAt: ISODateTime | null;
  /** Marked as spam by the site's spam filter or a person. Hidden unless asked for. */
  spam: boolean;
  name: string | null;
  email: string | null;
  phone: string | null;
  message: string | null;
  /** The page the form was sent from. */
  pageUrl: string | null;
  /** Every answer, in form order. */
  fields: SubmissionField[];
  /** Tagged as a lead: it then shows in the Leads section. */
  isLead: boolean;
  leadTaggedAt: ISODateTime | null;
  /** Who tagged it, by name. */
  leadTaggedBy: string | null;
  /** Its column on the Leads board, by id (src/lib/domain/lead-columns.ts). */
  leadColumn: string;
  /** Its card on the Teamwork Pipeline board, once created. */
  teamworkTaskId: number | null;
  /**
   * How the person reached the website, detected by the website's visit-source
   * script. Null for entries sent before it was installed, or from a form it cannot reach.
   */
  visitSource?: VisitSource | null;
}
