// The write side of the agent. Nothing here contacts a CRM: the file writer
// appends JSON lines to three local files.
//
// - suppressions: the do-not-contact list. Written without approval, because it
//   can only ever stop outreach. One line per address.
// - labels: the label label_reply accepted for a reply, with the change it
//   showed and the session it was accepted in. apply_lead_update writes only
//   that change. The latest line per reply in the same session wins, and the
//   relabelling cap counts lines per reply in the same session, so a repeated
//   eval run or a later conversation about the same reply starts fresh.
// - lead updates: the changes a person approved. A replay of the same change
//   for a reply is not written twice; a different change supersedes the last one.
//
// To write to a real CRM, implement LeadWriter and return it from getLeadWriter().

import { appendFile, mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { Label, LeadChange } from "./types.ts";

export interface SuppressionRecord {
  /** Lower-cased address. The key: an address is listed once. */
  email: string;
  status: "suppressed";
  replyId: string;
  reason: string;
  recordedAt: string;
}

export interface LabelRecord {
  replyId: string;
  label: Label;
  /** The change label_reply showed, or null when no lead record had the address. */
  change: LeadChange | null;
  /** The eve session that label_reply ran in. Absent in records written without one (tests, older lines). */
  sessionId?: string;
  recordedAt: string;
}

export interface LeadUpdateRecord {
  /** The reply id. */
  id: string;
  status: "applied";
  appliedAt: string;
  change: LeadChange;
  /** The label of the update for this reply that this one replaces, when a person relabelled it. */
  supersedes?: Label;
}

export interface LeadWriter {
  isSuppressed(email: string): Promise<boolean>;
  suppress(email: string, replyId: string, reason: string): Promise<SuppressionRecord>;
  recordLabel(replyId: string, label: Label, change: LeadChange | null, sessionId?: string): Promise<LabelRecord>;
  /** The latest accepted label for this reply, in this session when a sessionId is given. */
  latestLabel(replyId: string, sessionId?: string): Promise<LabelRecord | null>;
  /**
   * How many labels label_reply has accepted for this reply, in this session when a
   * sessionId is given. Optional so simple fakes need not implement it.
   */
  countLabels?(replyId: string, sessionId?: string): Promise<number>;
  applyUpdate(replyId: string, change: LeadChange): Promise<{ record: LeadUpdateRecord; alreadyApplied: boolean }>;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function buildSuppression(email: string, replyId: string, reason: string, now: Date): SuppressionRecord {
  return { email: normalizeEmail(email), status: "suppressed", replyId, reason, recordedAt: now.toISOString() };
}

export function buildUpdate(replyId: string, change: LeadChange, now: Date): LeadUpdateRecord {
  return { id: replyId, status: "applied", appliedAt: now.toISOString(), change };
}

export function defaultOutboxDir(): string {
  return process.env.REPLY_TRIAGE_OUTBOX_DIR?.trim() || join(process.cwd(), ".eve", "outbox");
}

export async function readJsonLines<T>(path: string): Promise<T[]> {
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
    .map((line) => JSON.parse(line) as T);
}

async function appendJsonLine(path: string, record: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await appendFile(path, `${JSON.stringify(record)}\n`, "utf8");
}

export function fileLeadWriter(dir: string = defaultOutboxDir(), now: () => Date = () => new Date()): LeadWriter {
  const suppressionsPath = join(dir, "reply-triage-suppressions.jsonl");
  const labelsPath = join(dir, "reply-triage-labels.jsonl");
  const updatesPath = join(dir, "reply-triage-lead-updates.jsonl");
  // With a sessionId, only that session's lines count; without one, only lines written without one.
  const labelsFor = async (replyId: string, sessionId: string | undefined) =>
    (await readJsonLines<LabelRecord>(labelsPath)).filter(
      (record) => record.replyId === replyId && record.sessionId === sessionId,
    );
  const findSuppression = async (email: string) =>
    (await readJsonLines<SuppressionRecord>(suppressionsPath)).find((record) => record.email === normalizeEmail(email));

  return {
    async isSuppressed(email) {
      return (await findSuppression(email)) !== undefined;
    },
    async suppress(email, replyId, reason) {
      const existing = await findSuppression(email);
      if (existing) return existing;
      const record = buildSuppression(email, replyId, reason, now());
      await appendJsonLine(suppressionsPath, record);
      return record;
    },
    async recordLabel(replyId, label, change, sessionId) {
      const record: LabelRecord = {
        replyId,
        label,
        change,
        ...(sessionId !== undefined ? { sessionId } : {}),
        recordedAt: now().toISOString(),
      };
      await appendJsonLine(labelsPath, record);
      return record;
    },
    async latestLabel(replyId, sessionId) {
      return (await labelsFor(replyId, sessionId)).at(-1) ?? null;
    },
    async countLabels(replyId, sessionId) {
      return (await labelsFor(replyId, sessionId)).length;
    },
    async applyUpdate(replyId, change) {
      const last = (await readJsonLines<LeadUpdateRecord>(updatesPath)).filter((record) => record.id === replyId).at(-1);
      // A replayed step carries the same change: do not write it twice.
      if (last && JSON.stringify(last.change) === JSON.stringify(change)) return { record: last, alreadyApplied: true };
      const record = buildUpdate(replyId, change, now());
      if (last) record.supersedes = last.change.label;
      await appendJsonLine(updatesPath, record);
      return { record, alreadyApplied: false };
    },
  };
}

export function getLeadWriter(): LeadWriter {
  return fileLeadWriter();
}
