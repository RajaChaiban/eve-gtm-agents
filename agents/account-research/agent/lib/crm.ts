// The "write" side of the agent. Nothing here contacts a CRM: the file version
// appends one JSON line per note to a local file.
//
// To write to a real CRM, write another object that implements CrmNotes (for
// example one that calls your CRM's notes API with the id as the idempotency
// key) and return it from getCrmNotes(). The save_crm_note tool and its
// approval stay as is.

import { appendFile, mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { CrmNote } from "./types.ts";

export interface CrmNoteRecord extends CrmNote {
  /**
   * Stable id for one save. The caller makes it unique across sessions
   * (session id plus call id); a repeat with the same id is not recorded twice.
   */
  id: string;
  status: "recorded";
  recordedAt: string;
}

export interface AppendResult {
  /**
   * recorded: written now. already_recorded: the same id and note were written
   * before (a replayed step). conflict: the id was used for a different note;
   * nothing was written and `record` is the earlier one.
   */
  outcome: "recorded" | "already_recorded" | "conflict";
  record: CrmNoteRecord;
}

export interface CrmNotes {
  append(id: string, note: CrmNote): Promise<AppendResult>;
}

export function buildRecord(id: string, note: CrmNote, now: Date): CrmNoteRecord {
  return { id, status: "recorded", recordedAt: now.toISOString(), ...note };
}

export function defaultNotesPath(): string {
  // Its own variable: lead-qualifier's outbox reads HARBOR_OUTBOX_PATH and writes
  // a different record shape. `||`, not `??`: a blank value means "not set".
  return process.env.HARBOR_CRM_NOTES_PATH?.trim() || join(process.cwd(), ".eve", "outbox", "account-research.jsonl");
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
function parseRecords(text: string): CrmNoteRecord[] {
  const records: CrmNoteRecord[] = [];
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    try {
      const value: unknown = JSON.parse(line);
      const record = value as Partial<CrmNoteRecord> | null;
      if (typeof record === "object" && record !== null && typeof record.id === "string" && typeof record.body === "string") {
        records.push(record as CrmNoteRecord);
      }
    } catch {
      // Not JSON: skip it.
    }
  }
  return records;
}

export async function readNotes(path: string): Promise<CrmNoteRecord[]> {
  return parseRecords(await readText(path));
}

// Appends to one file run one after another, so "look for the id, then write"
// cannot interleave. This covers one process only: several server processes
// writing the same file need a real store with a unique key on the id.
const queues = new Map<string, Promise<unknown>>();

export function fileCrmNotes(path: string = defaultNotesPath(), now: () => Date = () => new Date()): CrmNotes {
  async function appendNow(id: string, note: CrmNote): Promise<AppendResult> {
    const text = await readText(path);
    const existing = parseRecords(text).find((record) => record.id === id);
    if (existing) {
      const same = existing.accountDomain === note.accountDomain && existing.body === note.body;
      return { outcome: same ? "already_recorded" : "conflict", record: existing };
    }
    const record = buildRecord(id, note, now());
    await mkdir(dirname(path), { recursive: true });
    // Start on a fresh line if the last write was cut off before its newline.
    const lineBreak = text === "" || text.endsWith("\n") ? "" : "\n";
    await appendFile(path, `${lineBreak}${JSON.stringify(record)}\n`, "utf8");
    return { outcome: "recorded", record };
  }

  return {
    append(id, note) {
      const run = () => appendNow(id, note);
      const result = (queues.get(path) ?? Promise.resolve()).then(run, run);
      queues.set(
        path,
        result.catch(() => undefined),
      );
      return result;
    },
  };
}

export function getCrmNotes(): CrmNotes {
  return fileCrmNotes();
}
