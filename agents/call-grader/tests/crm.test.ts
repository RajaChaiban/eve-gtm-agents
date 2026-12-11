import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { buildRecord, crmRecordId, fileCrm, readCrmFile } from "../agent/lib/crm.ts";
import { CALLS } from "../agent/lib/fixtures.ts";
import { buildScorecard } from "../agent/lib/rules.ts";
import type { Scorecard } from "../agent/lib/types.ts";
import { strongCallJudgments, twoCoachingPoints } from "./helpers.ts";

function strongScorecard(): Scorecard {
  const call = CALLS.find((transcript) => transcript.id === "CALL-1001")!;
  const built = buildScorecard(call, strongCallJudgments, twoCoachingPoints);
  if (!built.ok) throw new Error(built.problems.join(" "));
  return built.scorecard;
}

const scorecard = strongScorecard();
const fixedNow = () => new Date("2026-03-05T10:00:00.000Z");

async function withTempFile(run: (path: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "call-grader-crm-"));
  try {
    await run(join(dir, "nested", "crm.jsonl"));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

describe("crm file writer", () => {
  it("builds a record without touching disk", () => {
    assert.deepEqual(buildRecord("call_1", scorecard, fixedNow()), {
      id: "call_1",
      status: "saved",
      savedAt: "2026-03-05T10:00:00.000Z",
      scorecard,
    });
  });

  it("reads a missing file as empty", async () => {
    await withTempFile(async (path) => {
      assert.deepEqual(await readCrmFile(path), []);
    });
  });

  it("appends one JSON line per scorecard and creates the folder", async () => {
    await withTempFile(async (path) => {
      const crm = fileCrm(path, fixedNow);
      const first = await crm.saveScorecard("call_1", scorecard);
      assert.equal(first.outcome, "saved");
      await crm.saveScorecard("call_2", { ...scorecard, callId: "CALL-1003" });
      const records = await readCrmFile(path);
      assert.deepEqual(records[0], first.record);
      assert.deepEqual(
        records.map((record) => record.scorecard.callId),
        ["CALL-1001", "CALL-1003"],
      );
    });
  });

  it("does not save the same scorecard twice under one id", async () => {
    await withTempFile(async (path) => {
      const crm = fileCrm(path, fixedNow);
      const first = await crm.saveScorecard("call_1", scorecard);
      const again = await crm.saveScorecard("call_1", structuredClone(scorecard));
      assert.deepEqual(again, { outcome: "already_saved", record: first.record });
      assert.equal((await readCrmFile(path)).length, 1);
    });
  });

  it("reports a conflict, and writes nothing, when an id already holds a different scorecard", async () => {
    await withTempFile(async (path) => {
      const crm = fileCrm(path, fixedNow);
      const first = await crm.saveScorecard("call_1", scorecard);
      const other = await crm.saveScorecard("call_1", { ...scorecard, callId: "CALL-1003", total: 0 });
      assert.deepEqual(other, { outcome: "conflict", record: first.record });
      assert.equal((await readCrmFile(path)).length, 1);
    });
  });

  it("builds the record id from the session id and the tool call id", () => {
    assert.equal(crmRecordId("sess_1", "call_1"), "sess_1:call_1");
    assert.notEqual(crmRecordId("sess_1", "call_1"), crmRecordId("sess_2", "call_1"));
  });
});
