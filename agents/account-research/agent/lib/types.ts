// Shared types for the account-research agent. No eve imports here: everything
// in agent/lib is plain TypeScript so it can be unit-tested without a model.

/** The kinds of outside research a brief is expected to have. "Nothing on file for" lists the missing ones. */
export const RESEARCH_KINDS = ["firmographics", "news", "tech_stack", "open_role"] as const;
/** Every kind of source: the research kinds, plus deals and activities read from a connected CRM. */
export const SOURCE_KINDS = [...RESEARCH_KINDS, "crm_deal", "crm_activity"] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];
/** Fresh sources of these kinds count as buying signals for the STRONG rule. CRM records do not. */
export const SIGNAL_KINDS: readonly SourceKind[] = ["news", "tech_stack", "open_role"];

/** One piece of research. Every claim in a brief must cite at least one `id`. */
export interface Source {
  /** Stable id, unique across all accounts, for example "TG-N1". */
  id: string;
  kind: SourceKind;
  title: string;
  text: string;
  /** Publication or observation date (YYYY-MM-DD), or null when the source has none. */
  date: string | null;
  url: string;
}

export interface Account {
  name: string;
  domain: string;
  /** Other names people type for this company. */
  aliases: string[];
  /** null when the data source does not know. */
  employees: number | null;
  industry: string;
  /** "UNKNOWN" when the data source does not say (a CRM has no such field). */
  businessModel: "B2B" | "B2C" | "AGENCY" | "OTHER" | "UNKNOWN";
  /** null when the data source does not say. */
  sellsSoftware: boolean | null;
  /** null when the data source does not say. */
  hasWebProduct: boolean | null;
  isHarborCustomer: boolean;
  /** The account's record id in the connected CRM. Absent for fixture accounts. */
  crmId?: string;
}

/** Everything the research sources hold on one account. */
export interface Dossier {
  account: Account;
  sources: Source[];
  /** The day the sources were fetched (YYYY-MM-DD). Source age is measured from here. */
  retrievedAt: string;
  /**
   * What could not be read this time (a source that failed, a list cut at its limit).
   * Absent or empty when everything was read. Shown to the model and printed in the note.
   */
  gaps?: string[];
}

/**
 * Result of looking up a typed domain or company name. "found" means an exact
 * match on a domain, name or alias. "ambiguous" covers everything that needs a
 * person to confirm: several exact matches, or one or more accounts whose name
 * only starts with what was typed.
 */
export type AccountMatch =
  | { status: "found"; account: Account }
  | { status: "ambiguous"; candidates: Account[]; reason?: string }
  | { status: "not_found"; reason?: string };

export const FITS = ["STRONG", "POSSIBLE", "POOR", "EXISTING_CUSTOMER"] as const;
export type Fit = (typeof FITS)[number];

export interface Claim {
  text: string;
  sourceIds: string[];
}

export const CLAIM_SECTIONS = ["whatTheyDo", "whyHarborFits", "likelyPains", "risks"] as const;
export type ClaimSection = (typeof CLAIM_SECTIONS)[number];

/** The brief the model writes. Key order matters: `fit` is decided last. */
export interface Brief {
  whatTheyDo: Claim[];
  whyHarborFits: Claim[];
  likelyPains: Claim[];
  risks: Claim[];
  questions: string[];
  fit: Fit;
}

/** What is written to the CRM for one approved brief. Built in code from a checked brief. */
export interface CrmNote {
  accountDomain: string;
  accountName: string;
  fit: Fit;
  /** The note text: each claim ends with its source ids in brackets, stale and undated ones marked. */
  body: string;
  /** Every source id the note cites. */
  sourceIds: string[];
  /** Source caveats computed in code. They are also the last section of `body`. */
  warnings: string[];
  /** The account's CRM record id, when a CRM is connected. The note is attached to it. */
  accountCrmId?: string;
}
