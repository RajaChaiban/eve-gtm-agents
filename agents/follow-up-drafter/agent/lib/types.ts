// Shared types for the follow-up drafter. No eve imports here: everything in
// agent/lib is plain TypeScript so it can be unit-tested without a model.

/**
 * One entry in a lead's thread record.
 * - email_sent: Harbor emailed the lead.
 * - email_received: the lead emailed Harbor.
 * - voicemail_left: a rep phoned and reached voicemail. The lead did not take part.
 * - call_held / meeting_held: a real conversation happened. The lead took part.
 */
export const TOUCH_KINDS = [
  "email_sent",
  "email_received",
  "voicemail_left",
  "call_held",
  "meeting_held",
] as const;
export type TouchKind = (typeof TOUCH_KINDS)[number];

export interface Touch {
  id: string;
  /** Calendar day, YYYY-MM-DD. */
  date: string;
  kind: TouchKind;
  /** Emails only. */
  subject?: string;
  /** Emails only. */
  body?: string;
  /** Calls, meetings and voicemails: the rep's note. */
  notes?: string;
}

export interface Lead {
  email: string;
  name: string;
  title: string;
  company: string;
  doNotContact: boolean;
  /** Why the lead is do-not-contact, when the CRM says. */
  doNotContactReason?: string;
}

export interface LeadThread {
  lead: Lead;
  /** Any order; the rules sort by date. */
  touches: Touch[];
}

/** The email the model drafts. */
export interface Draft {
  subject: string;
  body: string;
}
