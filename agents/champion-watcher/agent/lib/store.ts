// The "outward" side of the agent, and the review queue for scheduled runs.
// Nothing here contacts Slack, a CRM or a mail server: both stores append one
// JSON line per record to a local file.
//
// To post real alerts or send real email, write another object that implements
// Outbox and return it from getOutbox(). It must keep the same outcomes: the
// tools pass `${session id}:${call id}` as the record id, so a provider can use
// it as its idempotency key, and the change key must stay unique per kind.

import { appendFile, mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";

interface Recorded {
  /** Stable id for one write. A repeat with the same id is not recorded twice. */
  id: string;
  championId: string;
  /** The change this record is about; see changeKey() in rules.ts. */
  changeKey: string;
}

export interface AlertRecord extends Recorded {
  kind: "alert";
  /** Account owners the alert is addressed to. */
  to: string[];
  /** The fact line written by code. */
  facts: string;
  /** The alert text written by the model and approved by a person. */
  text: string;
  status: "recorded";
  recordedAt: string;
}

export interface EmailRecord extends Recorded {
  kind: "email";
  to: string;
  subject: string;
  body: string;
  status: "recorded";
  recordedAt: string;
}

export type OutboxRecord = AlertRecord | EmailRecord;
export type NewAlert = Omit<AlertRecord, "status" | "recordedAt">;
export type NewEmail = Omit<EmailRecord, "status" | "recordedAt">;

/** Drafts saved by a scheduled run, where nobody is present to approve. Nothing in it has been sent. */
export interface ReviewItem extends Recorded {
  facts: string;
  alertText: string;
  email: { to: string; subject: string; body: string } | null;
  status: "queued";
  queuedAt: string;
}
export type NewReviewItem = Omit<ReviewItem, "status" | "queuedAt">;

export interface AppendResult {
  /**
   * recorded: written now. already_recorded: this id was written before with the
   * same content (a replayed step). conflict: this id holds different content.
   * duplicate_change: another call already recorded this kind for this change.
   * In the last three cases nothing is written and `record` is the earlier one.
   */
  outcome: "recorded" | "already_recorded" | "conflict" | "duplicate_change";
  record: OutboxRecord;
}

export interface QueueResult {
  /**
   * queued: written now. already_queued: the same draft is queued for this change.
   * conflict: a different draft is queued for this change; nothing is written and
   * `item` is the queued one.
   */
  outcome: "queued" | "already_queued" | "conflict";
  item: ReviewItem;
}

export interface Outbox {
  append(record: NewAlert | NewEmail): Promise<AppendResult>;
  list(): Promise<OutboxRecord[]>;
}

export interface ReviewQueue {
  /** One draft per change key. */
  add(item: NewReviewItem): Promise<QueueResult>;
  list(): Promise<ReviewItem[]>;
}

// --- pure helpers -----------------------------------------------------------

export function buildOutboxRecord(record: NewAlert | NewEmail, now: Date): OutboxRecord {
  return { ...record, status: "recorded", recordedAt: now.toISOString() };
}

export function buildReviewItem(item: NewReviewItem, now: Date): ReviewItem {
  return { ...item, status: "queued", queuedAt: now.toISOString() };
}

/** Change keys that already have a record of the given kind. */
export function handledKeys(records: readonly OutboxRecord[], kind: OutboxRecord["kind"]): Set<string> {
  return new Set(records.filter((record) => record.kind === kind).map((record) => record.changeKey));
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (typeof value !== "object" || value === null) return value;
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return Object.fromEntries(entries.map(([key, inner]) => [key, sortKeys(inner)]));
}

/** The content a record was written with, without the fields the store adds. */
function content(record: NewAlert | NewEmail | NewReviewItem | OutboxRecord | ReviewItem): string {
  const { status: _status, recordedAt: _recordedAt, queuedAt: _queuedAt, ...rest } = record as Record<string, unknown>;
  return JSON.stringify(sortKeys(rest));
}

/**
 * A record of this kind for this change written by another call (any id but `id`). The
 * approval policies use it to refuse a repeat before a person is asked; the call's own id
 * is excluded so the re-check after approval and a replayed step still pass.
 */
export function earlierChangeRecord(
  records: readonly OutboxRecord[],
  kind: OutboxRecord["kind"],
  changeKey: string,
  id: string,
): OutboxRecord | null {
  return records.find((entry) => entry.kind === kind && entry.changeKey === changeKey && entry.id !== id) ?? null;
}

export function decideAppend(records: readonly OutboxRecord[], record: NewAlert | NewEmail): AppendResult | null {
  const sameId = records.find((entry) => entry.id === record.id);
  if (sameId) return { outcome: content(sameId) === content(record) ? "already_recorded" : "conflict", record: sameId };
  const sameChange = earlierChangeRecord(records, record.kind, record.changeKey, record.id);
  if (sameChange) return { outcome: "duplicate_change", record: sameChange };
  return null;
}

// --- file implementations ---------------------------------------------------

export function defaultStoreDir(): string {
  // `||`, not `??`: an empty value in the environment means "not set".
  return process.env.CHAMPION_WATCHER_OUTBOX_DIR?.trim() || join(process.cwd(), ".eve", "outbox");
}

async function readText(path: string): Promise<string> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "";
    throw error;
  }
}

/** One value per good line. A damaged line (a write that was cut off) is skipped, not fatal. */
function parseLines<T>(text: string): T[] {
  const values: T[] = [];
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    try {
      const value: unknown = JSON.parse(line);
      if (typeof value === "object" && value !== null && typeof (value as Recorded).id === "string") {
        values.push(value as T);
      }
    } catch {
      // Not JSON: skip it.
    }
  }
  return values;
}

export async function readJsonl<T>(path: string): Promise<T[]> {
  return parseLines<T>(await readText(path));
}

async function appendLine(path: string, text: string, value: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  // Start on a fresh line if the last write was cut off before its newline.
  const lineBreak = text === "" || text.endsWith("\n") ? "" : "\n";
  await appendFile(path, `${lineBreak}${JSON.stringify(value)}\n`, "utf8");
}

// Writes to one file run one after another, so "look, then write" cannot
// interleave. This covers one process; several server processes writing the
// same file need a real store with a unique key on the id and the change key.
const queues = new Map<string, Promise<unknown>>();

function serialized<T>(path: string, run: () => Promise<T>): Promise<T> {
  const result = (queues.get(path) ?? Promise.resolve()).then(run, run);
  queues.set(
    path,
    result.catch(() => undefined),
  );
  return result;
}

export function fileOutbox(
  path: string = join(defaultStoreDir(), "champion-watcher.jsonl"),
  now: () => Date = () => new Date(),
): Outbox {
  return {
    list: () => readJsonl<OutboxRecord>(path),
    append(record) {
      return serialized(path, async () => {
        const text = await readText(path);
        const earlier = decideAppend(parseLines<OutboxRecord>(text), record);
        if (earlier) return earlier;
        const built = buildOutboxRecord(record, now());
        await appendLine(path, text, built);
        return { outcome: "recorded" as const, record: built };
      });
    },
  };
}

export function fileReviewQueue(
  path: string = join(defaultStoreDir(), "champion-watcher-review.jsonl"),
  now: () => Date = () => new Date(),
): ReviewQueue {
  return {
    list: () => readJsonl<ReviewItem>(path),
    add(item) {
      return serialized(path, async () => {
        const text = await readText(path);
        const existing = parseLines<ReviewItem>(text).find((entry) => entry.changeKey === item.changeKey);
        if (existing) {
          return { outcome: content(existing) === content(item) ? "already_queued" : "conflict", item: existing };
        }
        const built = buildReviewItem(item, now());
        await appendLine(path, text, built);
        return { outcome: "queued" as const, item: built };
      });
    },
  };
}

export function getOutbox(): Outbox {
  return fileOutbox();
}

export function getReviewQueue(): ReviewQueue {
  return fileReviewQueue();
}
