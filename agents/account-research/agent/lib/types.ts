// Shared types for the account-research agent. No eve imports here: everything
// in agent/lib is plain TypeScript so it can be unit-tested without a model.

export const SOURCE_KINDS = ["firmographics", "news", "tech_stack", "open_role"] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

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
  businessModel: "B2B" | "B2C" | "AGENCY" | "OTHER";
  sellsSoftware: boolean;
  hasWebProduct: boolean;
  isHarborCustomer: boolean;
}

/** Everything the research sources hold on one account. */
export interface Dossier {
  account: Account;
  sources: Source[];
  /** The day the sources were fetched (YYYY-MM-DD). Source age is measured from here. */
  retrievedAt: string;
}

/**
 * Result of looking up a typed domain or company name. "found" means an exact
 * match on a domain, name or alias. "ambiguous" covers everything that needs a
 * person to confirm: several exact matches, or one or more accounts whose name
 * only starts with what was typed.
 */
export type AccountMatch =
  | { status: "found"; account: Account }
  | { status: "ambiguous"; candidates: Account[] }
  | { status: "not_found" };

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
}
