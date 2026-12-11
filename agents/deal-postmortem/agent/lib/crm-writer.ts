// The "write" side of the agent. Nothing here contacts a CRM: the file writer
// appends one JSON line per approved correction to a local file. The fixture
// deals are not changed, so get_deal keeps returning the original CRM reason;
// the writer itself treats the last line written for a deal as its current reason.
//
// To write to a real CRM, write another object that implements CrmWriter (for
// example one that calls the CRM API with record.id as the idempotency key)
// and return it from getCrmWriter(). The tool and its approval stay as is.

import { appendFile, mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { CrmLossReason, EvidenceQuote, LossReason } from "./types.ts";

export interface LossReasonUpdate {
  opportunityId: string;
  account: string;
  previousReason: CrmLossReason;
  newReason: LossReason;
  /** The verified quotes the correction rests on. */
  evidence: EvidenceQuote[];
  note: string;
}

export interface CrmWriteRecord extends LossReasonUpdate {
  /** Stable id for one write: session id plus call id. A repeat with the same id is not recorded twice. */
  id: string;
  status: "recorded";
  recordedAt: string;
}

export interface CrmWriteResult {
  /**
   * recorded: written now. already_recorded: the same id, deal and reason were
   * written before (a replayed step). conflict: the id was used for a different
   * deal or reason. unchanged: an earlier write already set this deal to this
   * reason. Only "recorded" writes; otherwise `record` is the earlier one.
   */
  outcome: "recorded" | "already_recorded" | "conflict" | "unchanged";
  record: CrmWriteRecord;
}

export interface CrmWriter {
  updateLossReason(id: string, update: LossReasonUpdate): Promise<CrmWriteResult>;
}

export function buildRecord(id: string, update: LossReasonUpdate, now: Date): CrmWriteRecord {
  return { id, status: "recorded", recordedAt: now.toISOString(), ...update };
}

export function defaultOutboxPath(): string {
  // `||`, not `??`: an empty value in the environment means "not set".
  return (
    process.env.DEAL_POSTMORTEM_OUTBOX_PATH?.trim() ||
    join(process.cwd(), ".eve", "outbox", "deal-postmortem.jsonl")
  );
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
function parseRecords(text: string): CrmWriteRecord[] {
  const records: CrmWriteRecord[] = [];
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    try {
      const value: unknown = JSON.parse(line);
      if (typeof value === "object" && value !== null && typeof (value as CrmWriteRecord).id === "string") {
        records.push(value as CrmWriteRecord);
      }
    } catch {
      // Not JSON: skip it.
    }
  }
  return records;
}

export async function readOutbox(path: string): Promise<CrmWriteRecord[]> {
  return parseRecords(await readText(path));
}

// "Look for the id, then write" is not atomic. That is enough for one local
// process answering one approval at a time; a real CRM needs a unique key on the id.
export function fileCrmWriter(
  path: string = defaultOutboxPath(),
  now: () => Date = () => new Date(),
): CrmWriter {
  return {
    async updateLossReason(id, update) {
      const text = await readText(path);
      const records = parseRecords(text);
      const sameId = records.find((record) => record.id === id);
      if (sameId) {
        const same = sameId.opportunityId === update.opportunityId && sameId.newReason === update.newReason;
        return { outcome: same ? "already_recorded" : "conflict", record: sameId };
      }
      // The fixture deal never changes, so the last line written for a deal is its current reason.
      const latest = records.filter((record) => record.opportunityId === update.opportunityId).at(-1);
      if (latest?.newReason === update.newReason) return { outcome: "unchanged", record: latest };
      const record = buildRecord(id, { ...update, previousReason: latest?.newReason ?? update.previousReason }, now());
      await mkdir(dirname(path), { recursive: true });
      // Start on a fresh line if the last write was cut off before its newline.
      const lineBreak = text === "" || text.endsWith("\n") ? "" : "\n";
      await appendFile(path, `${lineBreak}${JSON.stringify(record)}\n`, "utf8");
      return { outcome: "recorded", record };
    },
  };
}

export function getCrmWriter(): CrmWriter {
  return fileCrmWriter();
}
