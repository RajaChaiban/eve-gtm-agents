// The "send" side of the agent. Nothing here contacts a mail server: the file
// outbox appends one JSON line per email to a local file.
//
// Every recorded email also counts as a touch: lead-record.ts merges the outbox
// into the lead's thread, so the gap and the follow-up limit apply to the
// agent's own sends.
//
// To send real email, write another object that implements Outbox (for example
// one that calls your mail provider with the id as the idempotency key) and
// return it from getOutbox(). The send_follow_up tool and its approval stay as is.

import { appendFile, mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";

export interface OutboundEmail {
  to: string;
  subject: string;
  body: string;
  followUpNumber: number;
  /** The provider's "today" (YYYY-MM-DD) when the email was sent: the date of the touch it becomes. */
  date: string;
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
   * before (a replayed step). conflict: the id was used for a different email;
   * nothing was written and `record` is the earlier one.
   */
  outcome: "recorded" | "already_recorded" | "conflict";
  record: OutboxRecord;
}

export interface Outbox {
  append(id: string, email: OutboundEmail): Promise<AppendResult>;
  /** Every recorded email, oldest first. */
  read(): Promise<OutboxRecord[]>;
}

export function buildRecord(id: string, email: OutboundEmail, now: Date): OutboxRecord {
  return {
    id,
    status: "recorded",
    recordedAt: now.toISOString(),
    to: email.to,
    subject: email.subject,
    body: email.body,
    followUpNumber: email.followUpNumber,
    date: email.date,
  };
}

export function defaultOutboxPath(): string {
  // `||`, not `??`: an empty value in the environment means "not set".
  return process.env.HARBOR_OUTBOX_PATH?.trim() || join(process.cwd(), ".eve", "outbox", "follow-up-drafter.jsonl");
}

async function readText(path: string): Promise<string> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "";
    throw error;
  }
}

function isRecord(value: unknown): value is OutboxRecord {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === "string" &&
    typeof record.to === "string" &&
    typeof record.date === "string" &&
    typeof record.subject === "string" &&
    typeof record.body === "string"
  );
}

/** One record per good line. A damaged line (a write that was cut off) is skipped, not fatal. */
function parseRecords(text: string): OutboxRecord[] {
  const records: OutboxRecord[] = [];
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    try {
      const value: unknown = JSON.parse(line);
      if (isRecord(value)) records.push(value);
    } catch {
      // Not JSON: skip it.
    }
  }
  return records;
}

export async function readOutbox(path: string): Promise<OutboxRecord[]> {
  return parseRecords(await readText(path));
}

function sameEmail(record: OutboxRecord, email: OutboundEmail): boolean {
  return (
    record.to === email.to &&
    record.subject === email.subject &&
    record.body === email.body &&
    record.followUpNumber === email.followUpNumber &&
    record.date === email.date
  );
}

// Appends to one file run one after another, so "look for the id, then write"
// cannot interleave. This covers one process; several server processes writing
// the same file need a real store with a unique key on the id.
const queues = new Map<string, Promise<unknown>>();

export function fileOutbox(path: string = defaultOutboxPath(), now: () => Date = () => new Date()): Outbox {
  async function appendNow(id: string, email: OutboundEmail): Promise<AppendResult> {
    const text = await readText(path);
    const existing = parseRecords(text).find((record) => record.id === id);
    if (existing) return { outcome: sameEmail(existing, email) ? "already_recorded" : "conflict", record: existing };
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
    read() {
      return readOutbox(path);
    },
  };
}

export function getOutbox(): Outbox {
  return fileOutbox();
}
