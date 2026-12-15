// ThreadProvider backed by the shared CRM connector (@gtm/crm). Selected in
// providers.ts when CRM_PROVIDER names a real CRM.
//
// Mapping from the CRM's normalized activities to this agent's touches:
//
// | CRM activity                 | Touch                                             |
// | ---------------------------- | ------------------------------------------------- |
// | email, direction outbound    | email_sent                                        |
// | email, direction inbound     | email_received                                    |
// | email, direction unknown     | unknown kind -> BAD_RECORD (it could be a reply)  |
// | call (any direction)         | call_logged (outcome unknown: voicemail or talk)  |
// | meeting                      | meeting_logged (held, no-show or still to come)   |
// | no usable timestamp          | empty date -> BAD_RECORD                          |
//
// Nothing is guessed: whatever the rules cannot read safely blocks the follow-up.
// Notes and tasks are not read (they are not touches with the lead).

import type { CrmActivity, CrmConnector, CrmContact } from "@gtm/crm";
import type { ThreadProvider } from "./providers.ts";
import { LIMITS, parseDay } from "./rules.ts";
import type { Lead, LeadThread, Touch, TouchKind } from "./types.ts";

/** Longest text kept per activity for the checks. CRM email bodies can hold whole quoted histories. */
const MAX_STORED_TEXT = 20_000;

/** Marks an email whose direction the CRM did not give. Not a TouchKind, so the rules block it. */
export const UNKNOWN_EMAIL_DIRECTION = "email_direction_unknown";

/**
 * The calendar day (YYYY-MM-DD) of an ISO timestamp in a time zone, or "" when the
 * timestamp is missing or unreadable (the rules then report BAD_RECORD).
 */
export function dayInZone(iso: string | null, timeZone: string): string {
  if (iso === null) return "";
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "";
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(ms);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** True when `timeZone` is a zone this runtime knows. */
export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

function touchKind(activity: CrmActivity): TouchKind | null {
  switch (activity.kind) {
    case "email":
      if (activity.direction === "outbound") return "email_sent";
      if (activity.direction === "inbound") return "email_received";
      return UNKNOWN_EMAIL_DIRECTION as TouchKind;
    case "call":
      return "call_logged";
    case "meeting":
      return "meeting_logged";
    default:
      return null;
  }
}

const cap = (text: string) => (text.length > MAX_STORED_TEXT ? text.slice(0, MAX_STORED_TEXT) : text);

/** One CRM activity as a touch, or null for kinds that are not touches (notes, tasks). */
export function activityToTouch(activity: CrmActivity, timeZone: string): Touch | null {
  const kind = touchKind(activity);
  if (kind === null) return null;
  const touch: Touch = { id: `crm:${activity.id}`, date: dayInZone(activity.occurredAt, timeZone), kind };
  if (activity.kind === "email") {
    touch.subject = cap(activity.subject ?? "");
    touch.body = cap(activity.body);
  } else {
    const notes = [activity.subject, activity.body].filter((part) => part !== null && part.trim() !== "").join("\n");
    if (notes !== "") touch.notes = cap(notes);
  }
  return touch;
}

/** The CRM contact as a Lead. The phone number and owner are left out: the agent does not need them. */
export function contactToLead(contact: CrmContact, company: string): Lead {
  return {
    email: contact.email.trim().toLowerCase(),
    name: `${contact.firstName} ${contact.lastName}`.trim(),
    title: contact.title,
    company,
    // The connector gives a boolean; anything else stays as is so the rules report BAD_RECORD.
    doNotContact: contact.doNotContact,
    crmContactId: contact.id,
  };
}

export interface CrmProviderOptions {
  /** IANA zone used to turn timestamps into days, and for "today". Default UTC. */
  timeZone?: string;
  /** The clock. Default: the real date in `timeZone`. Inject a fixed one in tests. */
  now?: () => Date;
  /** A fixed "today" (YYYY-MM-DD), for example from HARBOR_TODAY. Wins over `now`. */
  today?: string;
}

export function crmThreadProvider(crm: CrmConnector, options: CrmProviderOptions = {}): ThreadProvider {
  const timeZone = options.timeZone ?? "UTC";
  const now = options.now ?? (() => new Date());
  const fixedToday = options.today !== undefined && parseDay(options.today) !== null ? options.today.trim() : null;

  return {
    async getThread(email) {
      const contact = await crm.findContactByEmail(email.trim());
      if (contact === null) return null;
      let company = "";
      if (contact.accountId !== null) {
        // The company name only helps the wording; a failure here does not block.
        try {
          company = (await crm.getAccount(contact.accountId))?.name ?? "";
        } catch {
          company = "";
        }
      }
      const activities = await crm.listActivities(
        { kind: "contact", id: contact.id },
        { kinds: ["email", "call", "meeting"], limit: LIMITS.maxThreadEntries },
      );
      const touches = activities
        .map((activity) => activityToTouch(activity, timeZone))
        .filter((touch): touch is Touch => touch !== null);
      const thread: LeadThread = { lead: contactToLead(contact, company), touches };
      if (activities.length >= LIMITS.maxThreadEntries) thread.incomplete = true;
      return thread;
    },
    today() {
      return fixedToday ?? dayInZone(now().toISOString(), timeZone);
    },
    async logSentEmail(lead, email) {
      if (lead.crmContactId === undefined) return null;
      const { id } = await crm.createNote({
        target: { kind: "contact", id: lead.crmContactId },
        title: `Follow-up ${email.followUpNumber}: ${email.subject}`,
        body:
          `Follow-up ${email.followUpNumber} approved by a person and recorded by the follow-up-drafter agent ` +
          `(outbox id ${email.outboxId}) on ${email.date}.\n\nSubject: ${email.subject}\n\n${email.body}`,
      });
      return { noteId: id };
    },
  };
}
