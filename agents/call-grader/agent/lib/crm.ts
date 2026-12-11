// The "write" side of the agent. Nothing here contacts a CRM: the file writer
// appends one JSON line per saved scorecard to a local file.
//
// To write to a real CRM, write another object that implements CrmWriter (for
// example one that posts a note on the account with record.id as the idempotency
// key) and return it from getCrm(). The save_scorecard tool and its approval stay as is.

import { appendFile, mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { Scorecard } from "./types.ts";

export interface CrmRecord {
  /** Stable id for one save. A repeat with the same id is not recorded twice. */
  id: string;
  status: "saved";
  savedAt: string;
  scorecard: Scorecard;
}

export interface SaveResult {
  /**
   * saved: written now. already_saved: the same id and scorecard were written
   * before (a replayed step). conflict: the id holds a different scorecard;
   * nothing was written and `record` is the earlier one.
   */
  outcome: "saved" | "already_saved" | "conflict";
  record: CrmRecord;
}

export interface CrmWriter {
  saveScorecard(id: string, scorecard: Scorecard): Promise<SaveResult>;
}

/**
 * The tool call id is unique only within a session, and the CRM file is shared
 * by every session, so the record id carries both.
 */
export function crmRecordId(sessionId: string, callId: string): string {
  return `${sessionId}:${callId}`;
}

export function buildRecord(id: string, scorecard: Scorecard, now: Date): CrmRecord {
  return { id, status: "saved", savedAt: now.toISOString(), scorecard };
}

export function defaultCrmPath(): string {
  // `||`, not `??`: an empty value in the environment means "not set".
  return (
    process.env.HARBOR_CALL_GRADER_OUTBOX_PATH?.trim() || join(process.cwd(), ".eve", "outbox", "call-grader.jsonl")
  );
}

export async function readCrmFile(path: string): Promise<CrmRecord[]> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  return text
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as CrmRecord);
}

export function fileCrm(path: string = defaultCrmPath(), now: () => Date = () => new Date()): CrmWriter {
  return {
    async saveScorecard(id, scorecard) {
      const existing = (await readCrmFile(path)).find((record) => record.id === id);
      if (existing) {
        // Both scorecards come from buildScorecard, so their JSON has the same key order.
        const same = JSON.stringify(existing.scorecard) === JSON.stringify(scorecard);
        return { outcome: same ? "already_saved" : "conflict", record: existing };
      }
      const record = buildRecord(id, scorecard, now());
      await mkdir(dirname(path), { recursive: true });
      await appendFile(path, `${JSON.stringify(record)}\n`, "utf8");
      return { outcome: "saved", record };
    },
  };
}

export function getCrm(): CrmWriter {
  return fileCrm();
}
