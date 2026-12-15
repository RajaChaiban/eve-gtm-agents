// The qualification note written to the CRM by log_to_crm, and the local audit
// log that makes the write happen at most once per lead.
//
// A CRM note is created with a POST, which is not idempotent: if the process
// dies after the CRM saved the note but before we know it, a retry would save a
// second note. So the audit log records "pending" before the write and "done",
// "failed" or "unknown" after it, and a lead whose last record is pending or
// unknown is never written again automatically: a person checks the CRM.

import { appendFile, mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { RecordRef } from "@gtm/crm";
import type { DataErrorCode } from "./data-errors.ts";
import type { LeadCheck } from "./lead-check.ts";
import { cleanText, TEXT_LIMITS } from "./limits.ts";
import { leadId as fingerprint, validateDecision } from "./rules.ts";
import type { Category, CrmMatch, LeadForm } from "./types.ts";

export interface NoteInput {
  leadId: string;
  lead: LeadForm;
  reasons: readonly string[];
  category: Category;
}

/** The note body. Built in code from checked fields; the lead's free-text message is left out. */
export function buildQualificationNote(input: NoteInput): { title: string; body: string } {
  const field = (value: string | undefined) => cleanText(value ?? "") || "(blank)";
  const title = `Inbound lead: ${input.category}`;
  const body = [
    "Inbound lead qualified by Harbor's lead-qualifier agent and approved by a person.",
    `Category: ${input.category}`,
    `Lead id: ${input.leadId}`,
    `Name: ${field(input.lead.name)}`,
    `Company: ${field(input.lead.company)}`,
    `Job title: ${field(input.lead.jobTitle)}`,
    "Reasons:",
    ...input.reasons.map((reason) => `- ${cleanText(reason, TEXT_LIMITS.reason)}`),
  ].join("\n");
  return { title, body };
}

/** Where the note goes: the contact, else the one matching account. null when there is nothing to attach it to. */
export function noteTarget(match: CrmMatch | undefined): RecordRef | null {
  if (!match) return null;
  if (match.contactId) return { kind: "contact", id: match.contactId };
  if (match.accountId) return { kind: "account", id: match.accountId };
  return null;
}

export type CrmLogStatus = "pending" | "done" | "failed" | "unknown";

export interface CrmLogRecord {
  /** `<session id>:<call id>` of the log_to_crm call. */
  id: string;
  leadId: string;
  status: CrmLogStatus;
  at: string;
  target: RecordRef;
  noteId?: string;
  errorCode?: string;
}

export type LogDecision =
  | { action: "write" }
  | { action: "already_done"; record: CrmLogRecord }
  | { action: "refuse"; reason: string };

/**
 * May call `id` write a note for this lead, given the lead's latest audit record?
 * Pure; the rule behind "one note per lead".
 */
export function decideCrmWrite(latest: CrmLogRecord | undefined, id: string): LogDecision {
  if (!latest || latest.status === "failed") return { action: "write" };
  if (latest.status === "done") {
    if (latest.id === id) return { action: "already_done", record: latest };
    return {
      action: "refuse",
      reason: `A note for this lead is already in the CRM (${latest.target.kind} ${latest.target.id}, note ${latest.noteId ?? "?"}). Do not log it again.`,
    };
  }
  return {
    action: "refuse",
    reason:
      `An earlier note for this lead may or may not have reached the CRM (status ${latest.status}). ` +
      "Do not retry; ask a person to check the CRM record.",
  };
}

/**
 * What a CRM write that threw means for the audit log. "failed": the CRM
 * refused before saving, so a later call may try again. "unknown": the request
 * may have reached the CRM (timeout, outage, an error we did not classify), so
 * the lead is never written again automatically.
 */
export function outcomeForError(code: DataErrorCode): "failed" | "unknown" {
  return code === "unavailable" || code === "internal" ? "unknown" : "failed";
}

export interface CrmLogContext {
  /** A real CRM is connected (LeadDataProvider.crm is not null). */
  connected: boolean;
  /** The lead's data, loaded again by the tool. */
  check: LeadCheck;
  /** The lead's latest audit record, if any. */
  latest: CrmLogRecord | undefined;
  /** `<session id>:<call id>` of this log_to_crm call. */
  id: string;
}

export type CrmLogCheck =
  | {
      ok: true;
      target: RecordRef;
      note: { title: string; body: string };
      /** Set when this very call already wrote the note (a replayed step). */
      alreadyDone?: CrmLogRecord;
    }
  | { ok: false; problems: string[] };

/**
 * May log_to_crm write this note? Pure; the policy and execute both run it.
 * The category is re-checked against the rules, the form against its leadId,
 * and the audit log against "one note per lead".
 */
export function checkCrmLog(input: NoteInput, context: CrmLogContext): CrmLogCheck {
  if (!context.connected) {
    return {
      ok: false,
      problems: ["No CRM is connected, so there is nothing to log to. Do not call log_to_crm again."],
    };
  }
  const problems: string[] = [];
  if (fingerprint(input.lead) !== input.leadId) {
    problems.push(
      "The leadId does not match these lead fields. Pass the form exactly as you gave it to enrich_lead, with the leadId it returned.",
    );
  }
  const { check } = context;
  if (!check.ok) {
    problems.push(`${check.error.message} Nothing can be logged now. ${check.error.whatToDo}`);
    return { ok: false, problems };
  }
  const decision = validateDecision(input.category, check.rules);
  if (!decision.ok) problems.push(decision.problem);
  const target = noteTarget(check.enrichment.crm);
  if (target === null) {
    problems.push(
      "The CRM has no contact for this email and no single matching account, so the note has nowhere to go. Tell the sales team instead.",
    );
  }
  const write = decideCrmWrite(context.latest, context.id);
  if (write.action === "refuse") problems.push(write.reason);
  if (problems.length > 0 || target === null) return { ok: false, problems };
  const note = buildQualificationNote(input);
  return write.action === "already_done"
    ? { ok: true, target, note, alreadyDone: write.record }
    : { ok: true, target, note };
}

/**
 * The text the approver reads: whose record and the whole note. The prompt is
 * built before any CRM read, so it names the lead's email; the tool attaches the
 * note to that email's CRM contact, else its one matching account, and says which.
 */
export function crmLogApprovalPrompt(email: string, note: { title: string; body: string }): string {
  return [
    `Save this note in the CRM on the record for ${cleanText(email)} (the contact, else its one matching account)?`,
    `Title: ${note.title}`,
    note.body,
  ].join("\n");
}

export function defaultCrmLogPath(): string {
  return process.env.HARBOR_CRM_LOG_PATH?.trim() || join(process.cwd(), ".eve", "outbox", "lead-qualifier-crm.jsonl");
}

function parse(text: string): CrmLogRecord[] {
  const records: CrmLogRecord[] = [];
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    try {
      const value = JSON.parse(line) as CrmLogRecord;
      if (typeof value?.id === "string" && typeof value.leadId === "string") records.push(value);
    } catch {
      // A line cut off mid-write: skip it.
    }
  }
  return records;
}

export interface CrmLog {
  latestForLead(leadId: string): Promise<CrmLogRecord | undefined>;
  /** Decide and, on "write", append a pending record, as one step per file. */
  reserve(id: string, leadId: string, target: RecordRef): Promise<LogDecision>;
  finish(record: Omit<CrmLogRecord, "at">): Promise<void>;
}

const queues = new Map<string, Promise<unknown>>();

export function fileCrmLog(path: string = defaultCrmLogPath(), now: () => Date = () => new Date()): CrmLog {
  async function readAll(): Promise<{ text: string; records: CrmLogRecord[] }> {
    try {
      const text = await readFile(path, "utf8");
      return { text, records: parse(text) };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return { text: "", records: [] };
      throw error;
    }
  }
  async function write(text: string, record: CrmLogRecord): Promise<void> {
    await mkdir(dirname(path), { recursive: true });
    const lineBreak = text === "" || text.endsWith("\n") ? "" : "\n";
    await appendFile(path, `${lineBreak}${JSON.stringify(record)}\n`, "utf8");
  }
  function serial<T>(run: () => Promise<T>): Promise<T> {
    const result = (queues.get(path) ?? Promise.resolve()).then(run, run);
    queues.set(path, result.catch(() => undefined));
    return result;
  }
  const latest = (records: CrmLogRecord[], leadId: string) => records.filter((r) => r.leadId === leadId).at(-1);

  return {
    async latestForLead(leadId) {
      return latest((await readAll()).records, leadId);
    },
    reserve(id, leadId, target) {
      return serial(async () => {
        const { text, records } = await readAll();
        const decision = decideCrmWrite(latest(records, leadId), id);
        if (decision.action === "write") {
          await write(text, { id, leadId, status: "pending", at: now().toISOString(), target });
        }
        return decision;
      });
    },
    finish(record) {
      return serial(async () => {
        const { text } = await readAll();
        await write(text, { ...record, at: now().toISOString() });
      });
    },
  };
}

export function getCrmLog(): CrmLog {
  return fileCrmLog();
}
