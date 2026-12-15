// The CRM side of the agent, through the shared connector in @gtm/crm.
//
// Reads: the lead for a sender address (findContactByEmail, its owner, its account).
// Writes, each one narrow:
// - setDoNotContact when the sender opts out. No approval: it can only stop outreach.
// - after a person approved apply_lead_update: setDoNotContact (unsubscribe only),
//   updateRecordFields({ leadStatus }) when the status is mapped and the CRM can
//   write it, and one note with the whole change (status, sequence, resume date,
//   owner tasks). The local outbox keeps its own record as the audit log.
//
// Not in a CRM: the reply itself (the mailbox, see gmail.ts) and the sequence
// state and resume date (the sequencing tool). Those stay in the local outbox and
// are written into the CRM note so the owner sees them.
//
// Every error is turned into a short sentence the model can act on. No raw error
// text and no credential ever reaches the model.

import { createHash } from "node:crypto";
import { appendFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { getCrmConnector, isCrmError, selectedProvider } from "@gtm/crm";
import type { ConnectorDeps, CrmConnector, CrmContact, CrmUser, Env } from "@gtm/crm";
import { defaultOutboxDir, readJsonLines } from "./lead-writer.ts";
import { emailDomain, POLICY } from "./rules.ts";
import type { Lead, LeadChange, LeadStatus } from "./types.ts";

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

/** A short, safe sentence for any error: what failed and what to do. Never the raw message. */
export function describeError(error: unknown): string {
  if (!isCrmError(error)) {
    return "An internal error stopped this step (not a CRM answer). Report it to an admin.";
  }
  const system = error.provider === "gmail" ? "The mailbox (Gmail)" : `The CRM (${error.provider})`;
  switch (error.code) {
    case "unavailable":
      return `${system} did not answer (timeout or outage). Try again later.`;
    case "rate_limited":
      return `${system} is limiting requests. Try again in a few minutes.`;
    case "unauthorized":
      return `${system} refused the agent's credentials, or a permission is missing. An admin must fix the connection.`;
    case "not_configured":
      return `${system} connection is not set up: required environment variables are missing or the provider name is unknown. An admin must fix it.`;
    case "invalid":
      return `${system} rejected the request as invalid, for example a lead-status value it does not have. An admin should check REPLY_TRIAGE_CRM_STATUS_MAP.`;
    case "not_found":
      return `${system} no longer has this record.`;
    case "unsupported":
      return `${system} cannot do this.`;
  }
}

// ---------------------------------------------------------------------------
// Lead status mapping (configurable: every CRM names its statuses differently)
// ---------------------------------------------------------------------------

export type CrmStatusMap = Partial<Record<LeadStatus, string>>;

const AGENT_STATUSES: readonly LeadStatus[] = [
  "in_sequence",
  "engaged",
  "nurture",
  "closed_lost",
  "wrong_contact",
  "unsubscribed",
];

/**
 * REPLY_TRIAGE_CRM_STATUS_MAP: a JSON object from this agent's statuses to the
 * CRM's own lead-status values, for example {"engaged":"CONNECTED"}. There is no
 * default: an unmapped status is not written to the CRM, and the result says so.
 * A malformed map is ignored as a whole, with the problem returned.
 */
export function parseStatusMap(raw: string | undefined): { map: CrmStatusMap; problem: string | null } {
  if (raw === undefined || raw.trim() === "") return { map: {}, problem: null };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { map: {}, problem: "REPLY_TRIAGE_CRM_STATUS_MAP is not valid JSON, so no status is written to the CRM." };
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { map: {}, problem: "REPLY_TRIAGE_CRM_STATUS_MAP must be a JSON object, so no status is written to the CRM." };
  }
  const map: CrmStatusMap = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (!(AGENT_STATUSES as readonly string[]).includes(key)) {
      return { map: {}, problem: `REPLY_TRIAGE_CRM_STATUS_MAP has an unknown status "${key.slice(0, 40)}", so no status is written to the CRM.` };
    }
    if (typeof value !== "string" || !/^[\w .:/-]{1,100}$/.test(value)) {
      return { map: {}, problem: `REPLY_TRIAGE_CRM_STATUS_MAP has an unusable value for "${key}", so no status is written to the CRM.` };
    }
    map[key as LeadStatus] = value;
  }
  return { map, problem: null };
}

/** The agent status for a CRM value, through the map. Only informative: no rule reads Lead.status. */
export function agentStatusFor(crmValue: string | null, map: CrmStatusMap): LeadStatus {
  if (crmValue === null) return "in_sequence";
  const matches = AGENT_STATUSES.filter((status) => map[status]?.toLowerCase() === crmValue.toLowerCase());
  return matches.length === 1 ? matches[0]! : "in_sequence";
}

// ---------------------------------------------------------------------------
// Reads: CRM contact -> Lead
// ---------------------------------------------------------------------------

/**
 * Only what the rules need. Phone, creation dates and other fields are dropped
 * here, so they never reach a tool result. An owner who is inactive, or has no
 * email, counts as no owner.
 */
export function contactToLead(contact: CrmContact, owner: CrmUser | null, accountName: string | null, map: CrmStatusMap): Lead {
  const name = `${contact.firstName} ${contact.lastName}`.replace(/\s+/g, " ").trim();
  return {
    email: contact.email.trim().toLowerCase(),
    name: name || contact.email,
    company: accountName?.trim() ?? "",
    title: contact.title,
    ownerEmail: owner !== null && owner.active && owner.email ? owner.email : "",
    status: agentStatusFor(contact.leadStatus, map),
    // Sequence state and resume date live in the sequencing tool, not the CRM.
    sequenceState: contact.doNotContact ? "stopped" : "active",
    doNotContact: contact.doNotContact,
    resumeOn: null,
    crmContactId: contact.id,
  };
}

/**
 * The lead for an address, read from the CRM. null for "no such contact" and for
 * a string that is not an address. A failed contact or owner lookup throws (the
 * change would be wrong without them); a failed account lookup only blanks the
 * company name, which appears in one task's wording.
 */
export async function findCrmLead(connector: CrmConnector, email: string, map: CrmStatusMap): Promise<Lead | null> {
  if (emailDomain(email) === null) return null;
  const contact = await connector.findContactByEmail(email.trim().toLowerCase());
  if (contact === null || contact.email.trim() === "") return null;
  let owner: CrmUser | null = null;
  if (contact.ownerId !== null) {
    owner = (await connector.listUsers()).find((user) => user.id === contact.ownerId) ?? null;
  }
  let accountName: string | null = null;
  if (contact.accountId !== null) {
    try {
      accountName = (await connector.getAccount(contact.accountId))?.name ?? null;
    } catch {
      accountName = null;
    }
  }
  return contactToLead(contact, owner, accountName, map);
}

// ---------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------

export type CrmStepName = "do_not_contact" | "lead_status" | "note";

export interface CrmStepResult {
  step: CrmStepName;
  status: "done" | "already_done" | "skipped" | "failed";
  detail: string;
}

interface JournalLine {
  replyId: string;
  changeKey: string;
  step: CrmStepName;
  status: "done" | "failed";
  detail: string;
  at: string;
  noteId?: string;
}

/** A stable key for one change, so a replayed apply never writes a second note. */
export function changeKey(change: LeadChange): string {
  return createHash("sha256").update(JSON.stringify(change)).digest("hex").slice(0, 16);
}

/** The note written to the CRM contact: the whole change, in plain text, capped in length. */
export function buildCrmNote(replyId: string, change: LeadChange): { title: string; body: string } {
  const lines = [
    `Reply triage for reply ${replyId}: labelled ${change.label}.`,
    change.set.status !== undefined ? `Status: ${change.set.status}.` : "Status: unchanged.",
    change.set.sequenceState !== undefined ? `Sequence: ${change.set.sequenceState}.` : "",
    change.set.resumeOn ? `Resume outreach on: ${change.set.resumeOn} (${change.resumeSource ?? "stated"}).` : "",
    change.set.doNotContact ? "Do-not-contact: set." : "",
    ...change.tasks.map((task) => `Task: ${task}`),
    ...change.notes.map((note) => `Note: ${note}`),
  ].filter((line) => line !== "");
  let body = lines.join("\n");
  if (body.length > POLICY.maxCrmNoteChars) body = `${body.slice(0, POLICY.maxCrmNoteChars - 20)}\n[note shortened]`;
  return { title: `Reply triage: ${change.label}`, body };
}

/** What the tools use to write to the CRM. null when no CRM is connected (CRM_PROVIDER unset or fixture). */
export interface CrmSync {
  readonly provider: string;
  /** Opt the address out in the CRM at once, no approval. Never throws. */
  optOut(email: string): Promise<CrmStepResult>;
  /** The approved change, step by step. Steps already done for this change are not repeated. Never throws. */
  applyChange(replyId: string, change: LeadChange, lead: Lead): Promise<CrmStepResult[]>;
  /** One sentence for the approval prompt: what the CRM will and will not receive. Never throws. */
  describeWrites(label: LeadChange["label"]): string;
}

export interface CrmSyncOptions {
  connector: () => CrmConnector;
  statusMap: CrmStatusMap;
  statusMapProblem: string | null;
  journalDir: string;
  now?: () => Date;
}

export function createCrmSync(options: CrmSyncOptions): CrmSync {
  const now = options.now ?? (() => new Date());
  const journalPath = join(options.journalDir, "reply-triage-crm-writes.jsonl");
  let cached: CrmConnector | null = null;
  const connector = () => (cached ??= options.connector());
  const provider = (() => {
    try {
      return connector().provider;
    } catch {
      return "unconfigured";
    }
  })();

  async function journal(line: JournalLine): Promise<void> {
    await mkdir(dirname(journalPath), { recursive: true });
    await appendFile(journalPath, `${JSON.stringify(line)}\n`, "utf8");
  }

  async function setDoNotContact(contactId: string): Promise<CrmStepResult> {
    try {
      await connector().setDoNotContact(contactId);
      return { step: "do_not_contact", status: "done", detail: `Opted out in the CRM (${provider}).` };
    } catch (error) {
      return {
        step: "do_not_contact",
        status: "failed",
        detail: `${describeError(error)} The CRM opt-out did not go through; the local do-not-contact list has the address. A person must set it in the CRM.`,
      };
    }
  }

  function statusSkipReason(status: LeadStatus): string | null {
    const unwritable = connector().capabilities.unwritableFields.contact ?? [];
    if (unwritable.includes("leadStatus")) {
      return `This CRM (${provider}) has no writable lead status. The status is in the note and the local outbox only.`;
    }
    if (options.statusMapProblem !== null) return options.statusMapProblem;
    if (options.statusMap[status] === undefined) {
      return `No CRM value is mapped for status "${status}" (REPLY_TRIAGE_CRM_STATUS_MAP). The status is in the note only.`;
    }
    return null;
  }

  return {
    provider,

    async optOut(email) {
      try {
        const contact = await connector().findContactByEmail(email.trim().toLowerCase());
        if (contact === null) {
          return { step: "do_not_contact", status: "skipped", detail: "No CRM contact has this address. The local do-not-contact list has it." };
        }
        if (contact.doNotContact) {
          return { step: "do_not_contact", status: "already_done", detail: "The CRM already marks this contact as opted out." };
        }
        return await setDoNotContact(contact.id);
      } catch (error) {
        return {
          step: "do_not_contact",
          status: "failed",
          detail: `${describeError(error)} The CRM opt-out did not go through; the local do-not-contact list has the address. A person must set it in the CRM.`,
        };
      }
    },

    async applyChange(replyId, change, lead) {
      const results: CrmStepResult[] = [];
      if (lead.crmContactId === undefined) {
        return [{ step: "note", status: "skipped", detail: "The lead has no CRM id, so nothing was written to the CRM." }];
      }
      const contactId = lead.crmContactId;
      const key = changeKey(change);
      let done: JournalLine[] = [];
      try {
        done = (await readJsonLines<JournalLine>(journalPath)).filter(
          (line) => line.replyId === replyId && line.changeKey === key && line.status === "done",
        );
      } catch {
        // An unreadable journal must not cause a second note: skip the note, still do the idempotent steps.
        done = [{ replyId, changeKey: key, step: "note", status: "done", detail: "journal unreadable", at: "" }];
      }
      const isDone = (step: CrmStepName) => done.some((line) => line.step === step);
      const record = async (result: CrmStepResult, noteId?: string) => {
        results.push(result);
        if (result.status === "done" || result.status === "failed") {
          try {
            await journal({ replyId, changeKey: key, step: result.step, status: result.status, detail: result.detail, at: now().toISOString(), noteId });
          } catch {
            // The CRM write happened; failing to log it must not hide that.
          }
        }
      };

      if (change.set.doNotContact === true) {
        await record(isDone("do_not_contact")
          ? { step: "do_not_contact", status: "already_done", detail: "Already opted out in the CRM for this change." }
          : await setDoNotContact(contactId));
      }

      if (change.set.status !== undefined) {
        const status = change.set.status;
        let skip: string | null;
        try {
          skip = statusSkipReason(status);
        } catch (error) {
          skip = describeError(error);
        }
        if (isDone("lead_status")) {
          await record({ step: "lead_status", status: "already_done", detail: "Lead status already written for this change." });
        } else if (skip !== null) {
          await record({ step: "lead_status", status: "skipped", detail: skip });
        } else {
          const value = options.statusMap[status]!;
          try {
            await connector().updateRecordFields({ kind: "contact", id: contactId, fields: { leadStatus: value } });
            await record({ step: "lead_status", status: "done", detail: `Lead status set to "${value}" in the CRM.` });
          } catch (error) {
            await record({ step: "lead_status", status: "failed", detail: `${describeError(error)} The lead status was not written.` });
          }
        }
      }

      if (isDone("note")) {
        await record({ step: "note", status: "already_done", detail: "The CRM note for this change already exists." });
      } else {
        const note = buildCrmNote(replyId, change);
        try {
          const { id } = await connector().createNote({ target: { kind: "contact", id: contactId }, ...note });
          await record({ step: "note", status: "done", detail: "A note with the change and the owner tasks was added to the CRM contact." }, id);
        } catch (error) {
          await record({ step: "note", status: "failed", detail: `${describeError(error)} The note was not added.` });
        }
      }
      return results;
    },

    describeWrites(label) {
      const parts = ["a note on the contact with the change and owner tasks"];
      if (label === "unsubscribe") parts.unshift("the do-not-contact flag");
      try {
        const status = { interested: "engaged", not_now: "nurture", not_interested: "closed_lost", out_of_office: null, wrong_person: "wrong_contact", unsubscribe: "unsubscribed" }[label] as LeadStatus | null;
        if (status !== null) {
          const skip = statusSkipReason(status);
          parts.push(skip === null ? `lead status "${options.statusMap[status]}"` : "no lead status (not mapped or not writable)");
        }
      } catch {
        parts.push("no lead status (CRM not reachable)");
      }
      return `In the CRM (${provider}): ${parts.join(", ")}. Sequence state and resume date stay in the local outbox.`;
    },
  };
}

/** The CRM writer for the configured CRM, or null when none is connected. */
export function getCrmSync(env: Env = process.env, deps: ConnectorDeps = {}): CrmSync | null {
  if (selectedProvider(env) === "fixture") return null;
  const { map, problem } = parseStatusMap(env.REPLY_TRIAGE_CRM_STATUS_MAP);
  return createCrmSync({
    connector: () => getCrmConnector(env, deps),
    statusMap: map,
    statusMapProblem: problem,
    journalDir: env.REPLY_TRIAGE_OUTBOX_DIR?.trim() || defaultOutboxDir(),
  });
}
