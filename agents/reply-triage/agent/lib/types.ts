// Shared types for reply triage. No eve imports here: everything in agent/lib
// is plain TypeScript so it can be unit-tested without a model.

export const LABELS = [
  "interested",
  "not_now",
  "not_interested",
  "out_of_office",
  "wrong_person",
  "unsubscribe",
] as const;
export type Label = (typeof LABELS)[number];

/** One inbound email reply on an outreach thread, as the mail source hands it over. */
export interface Reply {
  id: string;
  /** Sender address. The lead record is looked up by this. */
  from: string;
  /** The Harbor rep the reply was sent to. */
  to: string;
  subject: string;
  /** ISO 8601 timestamp. Dates in the body are resolved against this, not the clock. */
  receivedAt: string;
  /** Mail headers, when the source keeps them. Header names in any case. */
  headers: Record<string, string>;
  /** Plain-text body, including any quoted earlier message. */
  body: string;
}

export type LeadStatus =
  | "in_sequence"
  | "engaged"
  | "nurture"
  | "closed_lost"
  | "wrong_contact"
  | "unsubscribed";

export type SequenceState = "active" | "paused" | "stopped";

export interface Lead {
  email: string;
  name: string;
  company: string;
  title: string;
  /** The Harbor rep who owns the lead. */
  ownerEmail: string;
  status: LeadStatus;
  sequenceState: SequenceState;
  doNotContact: boolean;
  /** YYYY-MM-DD, or null when no resume date is set. */
  resumeOn: string | null;
  /** The contact's id in the connected CRM. Absent for fixture leads. */
  crmContactId?: string;
}

/**
 * Where a resume date came from: the reply's own words, those words cut to the
 * policy maximum, or the fallback number of days.
 */
export type ResumeSource = "stated" | "capped" | "default";

/**
 * The change one label makes to a lead record. Built in code by planChange();
 * the model never writes any of these fields.
 */
export interface LeadChange {
  leadEmail: string;
  label: Label;
  /** Fields to write. A field that is absent is left as it is. */
  set: {
    status?: LeadStatus;
    sequenceState?: SequenceState;
    /** Only ever `true`. Nothing in this agent can clear do-not-contact. */
    doNotContact?: true;
    resumeOn?: string | null;
  };
  /** null when the label sets no resume date. */
  resumeSource: ResumeSource | null;
  /** Follow-ups for the lead's owner. */
  tasks: string[];
  /** Things the approver should know before saying yes. */
  notes: string[];
}
