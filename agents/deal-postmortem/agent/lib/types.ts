// Shared types for the deal postmortem agent. No eve imports here: everything
// in agent/lib is plain TypeScript so it can be unit-tested without a model.

/** The fixed list a finding's primary reason must come from. */
export const LOSS_REASONS = [
  "price",
  "competitor",
  "no_decision",
  "timing",
  "missing_feature",
  "champion_left",
  "poor_fit",
] as const;
export type LossReason = (typeof LOSS_REASONS)[number];

/** What a rep can pick in the CRM: the same list plus a catch-all. */
export type CrmLossReason = LossReason | "other";

export type DealStage = "open" | "closed_won" | "closed_lost";

export type SourceKind = "note" | "email" | "call";

/** One piece of written evidence attached to a deal. */
export interface Source {
  /** Unique across all deals, for example "OPP-1003-C1". */
  id: string;
  kind: SourceKind;
  /** ISO date, YYYY-MM-DD. */
  date: string;
  /** Who wrote or said it. */
  author: string;
  /** The text a quote must be copied from. */
  text: string;
}

export interface Deal {
  id: string;
  account: string;
  domain: string;
  /** Annual contract value in US dollars. */
  amount: number;
  stage: DealStage;
  /** ISO date the deal closed, or null while it is open. */
  closedOn: string | null;
  owner: string;
  /** The reason the rep picked in the CRM. null when the deal is not closed-lost. */
  crmLossReason: CrmLossReason | null;
  /** The rep's free-text comment next to the picklist. */
  crmLossNote: string;
  sources: Source[];
}

/** One quote the model offers as evidence. */
export interface EvidenceQuote {
  sourceId: string;
  quote: string;
}
