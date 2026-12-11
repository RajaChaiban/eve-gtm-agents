// Everything the agent writes. Nothing here contacts a CRM: each write appends
// one JSON line to a local file under .eve/outbox/ (or HARBOR_OUTBOX_DIR).
//
// - crm-hygiene-writes.jsonl     approved merges and field updates (the "CRM writes")
// - crm-hygiene-decisions.jsonl  which record to keep, with reasons (the agent's own notes)
// - crm-hygiene-summaries.jsonl  the weekly summaries
//
// To write to a real CRM, implement HygieneOutbox (use the id as the
// idempotency key) and return it from getOutbox(). Tools and approval stay as is.

import { appendFile, mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Check, RecordedFieldUpdate, RecordedMerge, RecordKind, ScanCounts } from "./types.ts";

export type CrmWrite =
  | { type: "merge"; kind: RecordKind; pairId: string; keepId: string; discardId: string; reason: string }
  | { type: "field_update"; kind: RecordKind; recordId: string; field: string; value: string; reason: string };

export type CrmWriteRecord = CrmWrite & { id: string; status: "recorded"; recordedAt: string };

export interface MergeDecision {
  pairId: string;
  reasons: readonly string[];
  /** A record id, or LEAVE_BOTH. */
  keepId: string;
}

export type MergeDecisionRecord = MergeDecision & { id: string; recordedAt: string };

export interface WeeklySummary {
  highlights: readonly string[];
  summary: string;
  counts: ScanCounts;
  decisions: readonly MergeDecision[];
}

export type WeeklySummaryRecord = WeeklySummary & { id: string; status: "recorded"; recordedAt: string };

export interface AppendResult<T> {
  /**
   * recorded: written now. already_recorded: the same id and content were
   * written before (a replayed step). conflict: the id holds different content;
   * nothing was written and `record` is the earlier line.
   */
  outcome: "recorded" | "already_recorded" | "conflict";
  record: T;
}

/**
 * Re-checks the rules just before a write is recorded. It runs after the id
 * check (a replayed write is never refused) and before the append, with no
 * other write to the same outbox in between, so it sees every earlier write.
 */
export type WriteGuard = () => Promise<Check>;

/** What a guarded write can return: an AppendResult, or refused by the guard with nothing written. */
export type GuardedWriteResult =
  | AppendResult<CrmWriteRecord>
  | { outcome: "refused"; problem: string; allowedValues: readonly string[] };

export interface HygieneOutbox {
  /** Record an approved CRM write. A repeat with the same id is not recorded twice. */
  recordWrite(id: string, write: CrmWrite): Promise<AppendResult<CrmWriteRecord>>;
  /**
   * The same, but `guard` runs first in the same serialised step as the append,
   * so two writes that each pass the rules alone cannot both be recorded.
   */
  recordWrite(id: string, write: CrmWrite, guard: WriteGuard): Promise<GuardedWriteResult>;
  /** The merges on file, oldest first. */
  recordedMerges(): Promise<RecordedMerge[]>;
  /** The field updates on file, oldest first. */
  recordedFieldUpdates(): Promise<RecordedFieldUpdate[]>;
  saveDecision(id: string, decision: MergeDecision): Promise<AppendResult<MergeDecisionRecord>>;
  /** The latest decision for each pair. */
  latestDecisions(): Promise<Map<string, MergeDecisionRecord>>;
  saveSummary(id: string, summary: WeeklySummary): Promise<AppendResult<WeeklySummaryRecord>>;
}

/**
 * The id of one outward write. ctx.callId is unique only within its session and
 * the outbox is shared by every session, so the id carries both.
 */
export function writeId(sessionId: string, callId: string): string {
  return `${sessionId}:${callId}`;
}

export function defaultOutboxDir(): string {
  // `||`, not `??`: an empty value in the environment means "not set".
  return process.env.HARBOR_OUTBOX_DIR?.trim() || join(process.cwd(), ".eve", "outbox");
}

async function readText(path: string): Promise<string> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "";
    throw error;
  }
}

/** One object per good line. A damaged line (a write that was cut off) is skipped, not fatal. */
function parseLines<T>(text: string): T[] {
  const rows: T[] = [];
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    try {
      const value: unknown = JSON.parse(line);
      if (typeof value === "object" && value !== null && typeof (value as { id?: unknown }).id === "string") {
        rows.push(value as T);
      }
    } catch {
      // Not JSON: skip it.
    }
  }
  return rows;
}

export async function readJsonLines<T>(path: string): Promise<T[]> {
  return parseLines<T>(await readText(path));
}

/** Later lines win, so a pair that was decided twice keeps its newest decision. */
export function latestByPair(records: readonly MergeDecisionRecord[]): Map<string, MergeDecisionRecord> {
  const latest = new Map<string, MergeDecisionRecord>();
  for (const record of records) latest.set(record.pairId, record);
  return latest;
}

/** JSON with object keys sorted, so equal content compares equal whatever the key order. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    typeof v === "object" && v !== null && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)))
      : v,
  );
}

function content(record: object): string {
  const { id: _id, status: _status, recordedAt: _recordedAt, ...rest } = record as Record<string, unknown>;
  return canonical(rest);
}

// Appends to one file run one after another, so "look for the id, run the
// guard, then write" cannot interleave. This covers one process; several server processes writing
// the same file need a real store with a unique key on the id.
const queues = new Map<string, Promise<unknown>>();

export function fileOutbox(dir: string = defaultOutboxDir(), now: () => Date = () => new Date()): HygieneOutbox {
  const paths = {
    writes: join(dir, "crm-hygiene-writes.jsonl"),
    decisions: join(dir, "crm-hygiene-decisions.jsonl"),
    summaries: join(dir, "crm-hygiene-summaries.jsonl"),
  };

  type Refused = { outcome: "refused"; problem: string; allowedValues: readonly string[] };

  async function appendNow<T extends { id: string }>(
    path: string,
    record: T,
    guard?: WriteGuard,
  ): Promise<AppendResult<T> | Refused> {
    const text = await readText(path);
    const existing = parseLines<T>(text).find((line) => line.id === record.id);
    if (existing) {
      return { outcome: content(existing) === content(record) ? "already_recorded" : "conflict", record: existing };
    }
    if (guard) {
      const check = await guard();
      if (!check.ok) return { outcome: "refused", problem: check.problem, allowedValues: check.allowedValues };
    }
    await mkdir(dir, { recursive: true });
    // Start on a fresh line if the last write was cut off before its newline.
    const lineBreak = text === "" || text.endsWith("\n") ? "" : "\n";
    await appendFile(path, `${lineBreak}${JSON.stringify(record)}\n`, "utf8");
    return { outcome: "recorded", record };
  }

  function appendOnce<T extends { id: string }>(path: string, record: T): Promise<AppendResult<T>>;
  function appendOnce<T extends { id: string }>(path: string, record: T, guard?: WriteGuard): Promise<AppendResult<T> | Refused>;
  function appendOnce<T extends { id: string }>(path: string, record: T, guard?: WriteGuard): Promise<AppendResult<T> | Refused> {
    const run = () => appendNow(path, record, guard);
    const result = (queues.get(path) ?? Promise.resolve()).then(run, run);
    queues.set(
      path,
      result.catch(() => undefined),
    );
    return result;
  }

  function recordWrite(id: string, write: CrmWrite): Promise<AppendResult<CrmWriteRecord>>;
  function recordWrite(id: string, write: CrmWrite, guard: WriteGuard): Promise<GuardedWriteResult>;
  function recordWrite(id: string, write: CrmWrite, guard?: WriteGuard): Promise<GuardedWriteResult> {
    const record: CrmWriteRecord = { id, status: "recorded", recordedAt: now().toISOString(), ...write };
    return appendOnce<CrmWriteRecord>(paths.writes, record, guard);
  }

  return {
    recordWrite,
    async recordedMerges() {
      const writes = await readJsonLines<CrmWriteRecord>(paths.writes);
      return writes.flatMap((w) =>
        w.type === "merge" ? [{ id: w.id, kind: w.kind, pairId: w.pairId, keepId: w.keepId, discardId: w.discardId }] : [],
      );
    },
    async recordedFieldUpdates() {
      const writes = await readJsonLines<CrmWriteRecord>(paths.writes);
      return writes.flatMap((w) =>
        w.type === "field_update" && typeof w.recordId === "string" && typeof w.field === "string" && typeof w.value === "string"
          ? [{ id: w.id, kind: w.kind, recordId: w.recordId, field: w.field, value: w.value }]
          : [],
      );
    },
    saveDecision(id, decision) {
      return appendOnce<MergeDecisionRecord>(paths.decisions, { id, recordedAt: now().toISOString(), ...decision });
    },
    async latestDecisions() {
      return latestByPair(await readJsonLines<MergeDecisionRecord>(paths.decisions));
    },
    saveSummary(id, summary) {
      return appendOnce<WeeklySummaryRecord>(paths.summaries, {
        id,
        status: "recorded",
        recordedAt: now().toISOString(),
        ...summary,
      });
    },
  };
}

export function getOutbox(): HygieneOutbox {
  return fileOutbox();
}
