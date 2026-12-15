import assert from "node:assert/strict";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { CALLS } from "../agent/lib/fixtures.ts";
import { gradingKey, keepForPrompt, promptStoreDir, scorecardForPrompt } from "../agent/lib/prompt-store.ts";
import { approvalPrompt, buildScorecard } from "../agent/lib/rules.ts";
import type { Grading } from "../agent/lib/schemas.ts";
import { strongCallJudgments, twoCoachingPoints } from "./helpers.ts";

const grading: Grading = { callId: "CALL-1001", judgments: strongCallJudgments, coachingPoints: twoCoachingPoints };
const call = CALLS.find((transcript) => transcript.id === "CALL-1001")!;
const built = buildScorecard(call, grading.judgments, grading.coachingPoints);
if (!built.ok) throw new Error(built.problems.join(" "));
const scorecard = built.scorecard;

async function withTempDir(run: (dir: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "call-grader-prompts-"));
  try {
    await run(join(dir, "approvals"));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

describe("prompt store: the verified scorecard reaches the approval prompt across processes", () => {
  it("reads back what the policy kept, synchronously, from the tool input alone", async () => {
    await withTempDir(async (dir) => {
      await keepForPrompt(grading, scorecard, dir);
      // A plain JSON copy of the input stands in for another process: no shared memory.
      const input: unknown = JSON.parse(JSON.stringify(grading));
      assert.deepEqual(scorecardForPrompt(input, dir), scorecard);
      const prompt = approvalPrompt(grading, scorecardForPrompt(input, dir));
      assert.match(prompt, /\nCALL-1001: .+ \(\d{4}-\d{2}-\d{2}\), rep .+, account .+\.\n/);
      assert.match(prompt, /\nMeasures: the rep spoke/);
      assert.doesNotMatch(prompt, /could not be loaded/);
    });
  });

  it("names the file by the grading, so the same grading with extra spaces finds it", async () => {
    await withTempDir(async (dir) => {
      await keepForPrompt(grading, scorecard, dir);
      assert.deepEqual(scorecardForPrompt({ ...grading, callId: "  CALL-1001 " }, dir), scorecard);
      assert.equal(gradingKey({ ...grading, callId: " CALL-1001" }), gradingKey(grading));
      assert.deepEqual(await readdir(dir), [`${gradingKey(grading)}.json`]);
    });
  });

  it("returns nothing for a different grading, so a changed score never shows another scorecard", async () => {
    await withTempDir(async (dir) => {
      await keepForPrompt(grading, scorecard, dir);
      const changed = {
        ...grading,
        judgments: grading.judgments.map((line, index) => (index === 0 ? { ...line, score: "partly" as const } : line)),
      };
      assert.equal(scorecardForPrompt(changed, dir), undefined);
      assert.match(approvalPrompt(changed, scorecardForPrompt(changed, dir)), /could not be loaded/);
    });
  });

  it("returns nothing for unusable input, a missing folder or a damaged file", async () => {
    await withTempDir(async (dir) => {
      assert.equal(scorecardForPrompt(undefined, dir), undefined);
      assert.equal(scorecardForPrompt({ callId: "CALL-1001" }, dir), undefined);
      assert.equal(scorecardForPrompt(grading, dir), undefined);
      await keepForPrompt(grading, scorecard, dir);
      await writeFile(join(dir, `${gradingKey(grading)}.json`), "{not json", "utf8");
      assert.equal(scorecardForPrompt(grading, dir), undefined);
      await writeFile(join(dir, `${gradingKey(grading)}.json`), JSON.stringify({ callId: "CALL-1001" }), "utf8");
      assert.equal(scorecardForPrompt(grading, dir), undefined);
    });
  });

  it("never throws when the folder cannot be written", async () => {
    await withTempDir(async (dir) => {
      await writeFile(join(dir, "..", "blocker"), "a file, not a folder", "utf8");
      await keepForPrompt(grading, scorecard, join(dir, "..", "blocker", "approvals"));
    });
  });

  it("lives beside the CRM outbox and follows HARBOR_CALL_GRADER_OUTBOX_PATH at call time", () => {
    const before = process.env.HARBOR_CALL_GRADER_OUTBOX_PATH;
    try {
      process.env.HARBOR_CALL_GRADER_OUTBOX_PATH = join("run-1", "crm.jsonl");
      assert.equal(promptStoreDir(), join("run-1", "call-grader-approvals"));
    } finally {
      if (before === undefined) delete process.env.HARBOR_CALL_GRADER_OUTBOX_PATH;
      else process.env.HARBOR_CALL_GRADER_OUTBOX_PATH = before;
    }
  });
});
