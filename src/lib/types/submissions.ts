import type { ISODateTime } from "./common";

/** One answer on a website form, labelled as the form labels it. */
export interface SubmissionField {
  label: string;
  value: string;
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
}
