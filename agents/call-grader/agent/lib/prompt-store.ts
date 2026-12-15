// Hands the scorecard that save_scorecard's approval policy verified to the
// approval prompt. eve builds the prompt synchronously from the tool input
// alone, after the async policy, and not necessarily in the same process. So
// the policy writes the verified scorecard to a small file beside the CRM
// outbox, and the prompt reads it back synchronously.
//
// The file is named by a hash of the grading itself (not the tool call id,
// which is unique only within one session). The scorecard is a pure function
// of the grading and the call, so the same grading always maps to the same
// scorecard, from any session or process. If the file cannot be written or
// read, the prompt says the details could not be loaded (see approvalPrompt).

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { defaultCrmPath } from "./crm.ts";
import { type Grading, gradingSchema } from "./schemas.ts";
import type { Scorecard } from "./types.ts";

/** A folder beside the CRM outbox, so it follows HARBOR_CALL_GRADER_OUTBOX_PATH. */
export function promptStoreDir(): string {
  return join(dirname(defaultCrmPath()), "call-grader-approvals");
}

/** A stable name for a grading. Parsing first makes trimmed and untrimmed input the same. */
export function gradingKey(grading: Grading): string {
  const parsed = gradingSchema.parse(grading);
  return createHash("sha256").update(JSON.stringify(parsed)).digest("hex");
}

function fileFor(dir: string, grading: Grading): string {
  return join(dir, `${gradingKey(grading)}.json`);
}

/** Keep the verified scorecard for the prompt. Never throws: a lost entry only means a plainer prompt. */
export async function keepForPrompt(grading: Grading, scorecard: Scorecard, dir: string = promptStoreDir()): Promise<void> {
  try {
    const path = fileFor(dir, grading);
    await mkdir(dirname(path), { recursive: true });
    // Write then rename, so a prompt never reads a half-written file.
    const temp = `${path}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(temp, JSON.stringify(scorecard), "utf8");
    await rename(temp, path);
  } catch {
    // The prompt falls back to the grading the model submitted.
  }
}

/** The verified scorecard for this tool input, or undefined when none was kept or it cannot be read. */
export function scorecardForPrompt(input: unknown, dir: string = promptStoreDir()): Scorecard | undefined {
  const grading = gradingSchema.safeParse(input);
  if (!grading.success) return undefined;
  try {
    const value: unknown = JSON.parse(readFileSync(fileFor(dir, grading.data), "utf8"));
    return isScorecard(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

function isScorecard(value: unknown): value is Scorecard {
  if (typeof value !== "object" || value === null) return false;
  const card = value as Partial<Record<keyof Scorecard, unknown>>;
  return (
    typeof card.callId === "string" &&
    typeof card.rep === "string" &&
    typeof card.account === "string" &&
    typeof card.total === "number" &&
    Array.isArray(card.criteria) &&
    Array.isArray(card.coachingPoints) &&
    typeof card.measures === "object" &&
    card.measures !== null
  );
}
