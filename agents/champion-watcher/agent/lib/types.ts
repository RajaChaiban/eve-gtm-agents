// Shared types for the champion watcher. No eve imports here: everything in
// agent/lib is plain TypeScript so it can be unit-tested without a model.

export interface CompanyRef {
  name: string;
  domain: string;
}

export interface Owner {
  name: string;
  email: string;
}

/** A champion as the CRM had them at the last check. */
export interface Champion {
  id: string;
  name: string;
  /** Employer and title on file. */
  company: CompanyRef;
  title: string;
  /** ISO date of the last check that confirmed the record. An older observation is not a change. */
  lastCheckedAt: string;
  /** The Harbor rep who owns the champion's account on file. */
  accountOwner: Owner;
  /** Free text from the account owner. The model reads and weighs this. */
  relationshipNotes: string;
}

/** What the employment source says about a person today. */
export interface Employment {
  personId: string;
  /** null when the person has left and no new employer is listed. */
  company: CompanyRef | null;
  title: string | null;
  /** Work email at the current employer, when the source has one. */
  workEmail: string | null;
  /** ISO date the source last saw this state. */
  observedAt: string;
}

export interface CompanyProfile {
  name: string;
  domain: string;
  /** null when the data source does not know. */
  employees: number | null;
  businessModel: "B2B" | "B2C" | "AGENCY" | "OTHER";
  sellsSoftware: boolean;
  hasWebProduct: boolean;
  description: string;
}

/** A company's standing in Harbor's CRM. No record means no relationship. */
export interface CrmAccount {
  domain: string;
  status: "CUSTOMER" | "OPEN_OPPORTUNITY";
  owner: Owner;
  /** Set for open opportunities, for example "Evaluation". */
  opportunityStage: string | null;
}

export const CHANGE_KINDS = ["MOVED", "LEFT_UNKNOWN", "PROMOTED"] as const;
/** The three changes the watcher reports. */
export type ChangeKind = (typeof CHANGE_KINDS)[number];
/** Every outcome of comparing one champion with the employment source. */
export type Comparison =
  | ChangeKind
  | "TITLE_CHANGED"
  | "UNCHANGED"
  | "NOT_FOUND"
  | "STALE_SOURCE"
  | "NO_COMPANY_DOMAIN";

export const ACTIONS = ["OUTREACH", "ALERT_ONLY"] as const;
/** OUTREACH = alert the owner and draft an email to the champion. ALERT_ONLY = alert only. */
export type Action = (typeof ACTIONS)[number];

export type RunMode = "interactive" | "scheduled";
