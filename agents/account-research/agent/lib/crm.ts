// The "write" side of the agent. The file version appends one JSON line per note
// to a local file. With a CRM connected (CRM_PROVIDER, see providers.ts) the
// same file is the ledger of notes sent: each approved note is first written to
// the CRM account through the connector, then recorded here with the CRM's note
// id, so a replayed step finds its id in the ledger and does not write twice.
//
// The save_crm_note tool and its approval stay as they are either way.

import { appendFile, mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { CrmConnector } from "@gtm/crm";
import { ResearchError } from "./errors.ts";
import { getResearchProvider } from "./providers.ts";
import type { CrmNote } from "./types.ts";

export interface CrmNoteRecord extends CrmNote {
  /**
   * Stable id for one save. The caller makes it unique across sessions
   * (session id plus call id); a repeat with the same id is not recorded twice.
   */
  id: string;
  status: "recorded";
  recordedAt: string;
  /** The note's id in the connected CRM. Absent when no CRM is connected. */
  crmNoteId?: string;
}

/** Writes one note somewhere outside the file (a CRM) and returns the id it got there. */
export type DeliverNote = (note: CrmNote) => Promise<{ id: string }>;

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

export function fileCrmNotes(
  path: string = defaultNotesPath(),
  now: () => Date = () => new Date(),
  deliver?: DeliverNote,
): CrmNotes {
  async function appendNow(id: string, note: CrmNote): Promise<AppendResult> {
    const text = await readText(path);
    const existing = parseRecords(text).find((record) => record.id === id);
    if (existing) {
      const same = existing.accountDomain === note.accountDomain && existing.body === note.body;
      return { outcome: same ? "already_recorded" : "conflict", record: existing };
    }
    // Written outside first: if that fails, nothing is recorded and the error reaches the tool.
    const delivered = deliver === undefined ? undefined : await deliver(note);
    const record: CrmNoteRecord = {
      ...buildRecord(id, note, now()),
      ...(delivered === undefined ? {} : { crmNoteId: delivered.id }),
    };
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

/** Attach a note to its account in a connected CRM. A note without the account's CRM id cannot go there. */
export function deliverToCrm(connector: CrmConnector): DeliverNote {
  return async (note) => {
    if (note.accountCrmId === undefined) {
      throw new ResearchError("no_crm_record", `${note.accountName} has no CRM record id, so the note has nowhere to go.`);
    }
    return connector.createNote({
      target: { kind: "account", id: note.accountCrmId },
      body: note.body,
      title: `Account research brief: ${note.accountName}`,
    });
  };
}

/** The notes store for this process. The path is read on every call, so HARBOR_CRM_NOTES_PATH set later still applies. */
export function getCrmNotes(): CrmNotes {
  const connector = getResearchProvider().crm;
  return fileCrmNotes(defaultNotesPath(), undefined, connector === null ? undefined : deliverToCrm(connector));
}
