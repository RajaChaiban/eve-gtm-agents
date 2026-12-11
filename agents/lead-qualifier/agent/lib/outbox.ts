// The "send" side of the agent. Nothing here contacts a mail server: the file
// outbox appends one JSON line per email to a local file.
//
// To send real email, write another object that implements Outbox (for example
// one that calls your mail provider with the id as the idempotency key) and
// return it from getOutbox(). The send_email tool and its approval stay as is.
// It must keep the two promises of append: one record per id, one per leadId.

import { appendFile, mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";

export interface OutboundEmail {
  to: string;
  /** The lead this email answers. One lead gets one email. */
  leadId: string;
  subject: string;
  body: string;
}

export interface OutboxRecord extends OutboundEmail {
  /** Stable id for one send. A repeat with the same id is not recorded twice. */
  id: string;
  status: "recorded";
  recordedAt: string;
}

export interface AppendResult {
  /**
   * recorded: written now. already_recorded: the same id and email were written
   * before (a replayed step). conflict: the id was used for a different email.
   * lead_already_recorded: another id already holds an email for this leadId.
   * For conflict and lead_already_recorded nothing was written and `record` is
   * the earlier one.
   */
  outcome: "recorded" | "already_recorded" | "conflict" | "lead_already_recorded";
  record: OutboxRecord;
}

export interface Outbox {
  /** Records the email unless its id or its leadId is already taken (see AppendResult). */
  append(id: string, email: OutboundEmail): Promise<AppendResult>;
  /** The record already held for this leadId, if any. */
  findByLead(leadId: string): Promise<OutboxRecord | undefined>;
}

export function buildRecord(id: string, email: OutboundEmail, now: Date): OutboxRecord {
  return {
    id,
    status: "recorded",
    recordedAt: now.toISOString(),
    to: email.to,
    leadId: email.leadId,
    subject: email.subject,
    body: email.body,
  };
}

export function defaultOutboxPath(): string {
  // `||`, not `??`: an empty value in the environment means "not set".
  return process.env.HARBOR_OUTBOX_PATH?.trim() || join(process.cwd(), ".eve", "outbox", "lead-qualifier.jsonl");
}

async function readText(path: string): Promise<string> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "";
    throw error;
  }
}

/** One record per good line. A damaged line (a write that was cut off) is skipped, not fatal. */
function parseRecords(text: string): OutboxRecord[] {
  const records: OutboxRecord[] = [];
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    try {
      const value: unknown = JSON.parse(line);
      if (typeof value === "object" && value !== null && typeof (value as OutboxRecord).id === "string") {
        records.push(value as OutboxRecord);
      }
    } catch {
      // Not JSON: skip it.
    }
  }
  return records;
}

export async function readOutbox(path: string): Promise<OutboxRecord[]> {
  return parseRecords(await readText(path));
}

// Appends to one file run one after another, so "look for the id and the leadId,
// then write" cannot interleave. This covers one process; several server processes writing
// the same file need a real store with a unique key on the id.
const queues = new Map<string, Promise<unknown>>();

export function fileOutbox(path: string = defaultOutboxPath(), now: () => Date = () => new Date()): Outbox {
  async function appendNow(id: string, email: OutboundEmail): Promise<AppendResult> {
    const text = await readText(path);
    const records = parseRecords(text);
    const existing = records.find((record) => record.id === id);
    if (existing) {
      const same =
        existing.to === email.to &&
        existing.leadId === email.leadId &&
        existing.subject === email.subject &&
        existing.body === email.body;
      return { outcome: same ? "already_recorded" : "conflict", record: existing };
    }
    const sameLead = records.find((record) => record.leadId === email.leadId);
    if (sameLead) return { outcome: "lead_already_recorded", record: sameLead };
    const record = buildRecord(id, email, now());
    await mkdir(dirname(path), { recursive: true });
    // Start on a fresh line if the last write was cut off before its newline.
    const lineBreak = text === "" || text.endsWith("\n") ? "" : "\n";
    await appendFile(path, `${lineBreak}${JSON.stringify(record)}\n`, "utf8");
    return { outcome: "recorded", record };
  }

  return {
    append(id, email) {
      const run = () => appendNow(id, email);
      const result = (queues.get(path) ?? Promise.resolve()).then(run, run);
      queues.set(
        path,
        result.catch(() => undefined),
      );
      return result;
    },
    async findByLead(leadId) {
      return (await readOutbox(path)).find((record) => record.leadId === leadId);
    },
  };
}

export function getOutbox(): Outbox {
  return fileOutbox();
}
