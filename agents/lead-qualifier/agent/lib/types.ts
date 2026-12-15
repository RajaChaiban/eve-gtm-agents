// Shared types for the lead qualifier. No eve imports here: everything in
// agent/lib is plain TypeScript so it can be unit-tested without a model.

export const CATEGORIES = ["QUALIFIED", "FOLLOW_UP", "SUPPORT", "NOT_SALES"] as const;
export type Category = (typeof CATEGORIES)[number];

/** The contact-sales form as submitted. Fields may be blank; rules.ts checks that. */
export interface LeadForm {
  name: string;
  email: string;
  company: string;
  jobTitle?: string;
  message: string;
}

export interface Person {
  name: string;
  title: string;
}

export interface Company {
  name: string;
  domain: string;
  /** null when the data source does not know. */
  employees: number | null;
  industry: string;
  /** UNKNOWN when no source says. An unknown fact blocks QUALIFIED, it never passes it. */
  businessModel: "B2B" | "B2C" | "AGENCY" | "OTHER" | "UNKNOWN";
  /** null when no source says. */
  sellsSoftware: boolean | null;
  /** null when no source says. */
  hasWebProduct: boolean | null;
  isHarborCustomer: boolean;
}

/**
 * Where the lead sits in the CRM. Present only when a real CRM is connected.
 * Ids and an owner name only: no phone numbers, no other people's emails.
 */
export interface CrmMatch {
  contactId: string | null;
  /** The one account this lead belongs to; null when none or several match. */
  accountId: string | null;
  ownerId: string | null;
  ownerName: string | null;
  /** The CRM marks this person as opted out of email. send_email refuses. */
  doNotContact: boolean;
}

/** What the enrichment source knows about a lead's email address. */
export interface Enrichment {
  person: Person | null;
  company: Company | null;
  /** Only with a real CRM. Absent in fixture mode. */
  crm?: CrmMatch;
  /** Data that could not be loaded or was ambiguous, in plain words. Absent in fixture mode. */
  warnings?: string[];
}

/** Free-text research about a company. The model reads and weighs this. */
export interface Research {
  domain: string;
  summary: string;
  recentNews: string[];
  techSignals: string[];
  hiringSignals: string[];
}
