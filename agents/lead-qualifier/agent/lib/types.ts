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
  businessModel: "B2B" | "B2C" | "AGENCY" | "OTHER";
  sellsSoftware: boolean;
  hasWebProduct: boolean;
  isHarborCustomer: boolean;
}

/** What the enrichment source knows about a lead's email address. */
export interface Enrichment {
  person: Person | null;
  company: Company | null;
}

/** Free-text research about a company. The model reads and weighs this. */
export interface Research {
  domain: string;
  summary: string;
  recentNews: string[];
  techSignals: string[];
  hiringSignals: string[];
}
