import assert from "node:assert/strict";
import { appendFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileOutbox, latestByPair, readJsonLines, writeId } from "../agent/lib/outbox.ts";
import type { CrmWrite, MergeDecisionRecord } from "../agent/lib/outbox.ts";

const fixedNow = () => new Date("2026-12-07T07:00:00.000Z");
const merge: CrmWrite = {
  type: "merge",
  kind: "contact",
  pairId: "contact:c_201+c_202",
  keepId: "c_201",
  discardId: "c_202",
  reason: "c_201 is linked to billing.",
};
const ownerFix: CrmWrite = {
  type: "field_update",
  kind: "account",
  recordId: "a_103",
  field: "ownerId",
  value: "u_farah",
  reason: "Asked by Farah.",
};

async function withTempDir(run: (dir: string) => Promise<void>): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), "crm-hygiene-outbox-"));
  try {
    await run(join(root, "nested", "outbox"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

describe("writeId", () => {
  it("carries the session id, because a call id is unique only within its session", () => {
    assert.equal(writeId("sess_a", "call_1"), "sess_a:call_1");
    assert.notEqual(writeId("sess_a", "call_1"), writeId("sess_b", "call_1"));
  });
});

describe("outbox", () => {
  it("reads a missing file as empty", async () => {
    await withTempDir(async (dir) => {
      assert.deepEqual(await readJsonLines(join(dir, "nothing.jsonl")), []);
      const outbox = fileOutbox(dir, fixedNow);
      assert.equal((await outbox.latestDecisions()).size, 0);
      assert.deepEqual(await outbox.recordedMerges(), []);
    });
  });

  it("appends one JSON line per write and creates the folder", async () => {
    await withTempDir(async (dir) => {
      const outbox = fileOutbox(dir, fixedNow);
      const first = await outbox.recordWrite("s:call_1", merge);
      await outbox.recordWrite("s:call_2", ownerFix);
      assert.deepEqual(first, {
        outcome: "recorded",
        record: { id: "s:call_1", status: "recorded", recordedAt: "2026-12-07T07:00:00.000Z", ...merge },
      });
      const lines = await readJsonLines<{ id: string; type: string }>(join(dir, "crm-hygiene-writes.jsonl"));
      assert.deepEqual(
        lines.map((line) => [line.id, line.type]),
        [
          ["s:call_1", "merge"],
          ["s:call_2", "field_update"],
        ],
      );
    });
  });

  it("records the same call id from two sessions as two writes", async () => {
    await withTempDir(async (dir) => {
      const outbox = fileOutbox(dir, fixedNow);
      const a = await outbox.recordWrite(writeId("sess_a", "call_1"), merge);
      const b = await outbox.recordWrite(writeId("sess_b", "call_1"), ownerFix);
      assert.deepEqual([a.outcome, b.outcome], ["recorded", "recorded"]);
      assert.equal(b.record.type, "field_update");
      assert.equal((await readJsonLines(join(dir, "crm-hygiene-writes.jsonl"))).length, 2);
    });
  });

  it("reports a replay of the same write as already recorded and writes nothing", async () => {
    await withTempDir(async (dir) => {
      const later = () => new Date("2026-12-08T09:00:00.000Z");
      const first = await fileOutbox(dir, fixedNow).recordWrite("s:call_1", merge);
      const again = await fileOutbox(dir, later).recordWrite("s:call_1", { ...merge });
      assert.equal(again.outcome, "already_recorded");
      assert.deepEqual(again.record, first.record);
      assert.equal((await readJsonLines(join(dir, "crm-hygiene-writes.jsonl"))).length, 1);
    });
  });

  it("reports a different write under a used id as a conflict and writes nothing", async () => {
    await withTempDir(async (dir) => {
      const outbox = fileOutbox(dir, fixedNow);
      const first = await outbox.recordWrite("call_1", merge);
      const other = await outbox.recordWrite("call_1", ownerFix);
      assert.equal(other.outcome, "conflict");
      assert.deepEqual(other.record, first.record);
      const flipped = await outbox.recordWrite("call_1", { ...merge, keepId: "c_202", discardId: "c_201" });
      assert.equal(flipped.outcome, "conflict");
      assert.equal((await readJsonLines(join(dir, "crm-hygiene-writes.jsonl"))).length, 1);
    });
  });

  it("does not lose or repeat writes made at the same time", async () => {
    await withTempDir(async (dir) => {
      const outbox = fileOutbox(dir, fixedNow);
      const distinct = Array.from({ length: 8 }, (_, i) => outbox.recordWrite(`s:call_${i}`, merge));
      const repeats = Array.from({ length: 5 }, () => outbox.recordWrite("s:same", ownerFix));
      const results = await Promise.all([...distinct, ...repeats]);
      assert.equal(results.filter((r) => r.outcome === "recorded").length, 9);
      assert.equal(results.filter((r) => r.outcome === "already_recorded").length, 4);
      assert.equal((await readJsonLines(join(dir, "crm-hygiene-writes.jsonl"))).length, 9);
    });
  });

  it("lists recorded merges only, and skips a damaged line", async () => {
    await withTempDir(async (dir) => {
      const outbox = fileOutbox(dir, fixedNow);
      await outbox.recordWrite("s:call_1", ownerFix);
      await mkdir(dir, { recursive: true });
      await appendFile(join(dir, "crm-hygiene-writes.jsonl"), '{"id":"cut off', "utf8");
      await outbox.recordWrite("s:call_2", merge);
      assert.deepEqual(
        (await outbox.recordedMerges()).map((m) => [m.id, m.pairId, m.keepId, m.discardId]),
        [["s:call_2", "contact:c_201+c_202", "c_201", "c_202"]],
      );
    });
  });

  it("lists recorded field updates only, oldest first", async () => {
    await withTempDir(async (dir) => {
      const outbox = fileOutbox(dir, fixedNow);
      assert.deepEqual(await outbox.recordedFieldUpdates(), []);
      await outbox.recordWrite("s:call_1", ownerFix);
      await outbox.recordWrite("s:call_2", merge);
      await outbox.recordWrite("s:call_3", { ...ownerFix, value: "u_ines" });
      assert.deepEqual(await outbox.recordedFieldUpdates(), [
        { id: "s:call_1", kind: "account", recordId: "a_103", field: "ownerId", value: "u_farah" },
        { id: "s:call_3", kind: "account", recordId: "a_103", field: "ownerId", value: "u_ines" },
      ]);
    });
  });

  it("runs the guard inside the queue and records nothing when it refuses", async () => {
    await withTempDir(async (dir) => {
      const outbox = fileOutbox(dir, fixedNow);
      const refused = await outbox.recordWrite("s:call_1", merge, async () => ({
        ok: false,
        problem: "No.",
        allowedValues: ["x"],
      }));
      assert.deepEqual(refused, { outcome: "refused", problem: "No.", allowedValues: ["x"] });
      assert.deepEqual(await readJsonLines(join(dir, "crm-hygiene-writes.jsonl")), []);
      // The guard sees the writes made before it: only the first of two racing calls passes.
      const onlyOnce = async () =>
        (await outbox.recordedMerges()).length === 0
          ? { ok: true as const }
          : { ok: false as const, problem: "Already merged.", allowedValues: [] };
      const results = await Promise.all([
        outbox.recordWrite("s:call_2", merge, onlyOnce),
        outbox.recordWrite("s:call_3", { ...merge, keepId: "c_202", discardId: "c_201" }, onlyOnce),
      ]);
      assert.deepEqual(results.map((r) => r.outcome), ["recorded", "refused"]);
    });
  });

  it("does not ask the guard about a replayed write", async () => {
    await withTempDir(async (dir) => {
      const outbox = fileOutbox(dir, fixedNow);
      await outbox.recordWrite("s:call_1", merge);
      const replay = await outbox.recordWrite("s:call_1", merge, async () => ({ ok: false, problem: "No.", allowedValues: [] }));
      assert.equal(replay.outcome, "already_recorded");
    });
  });

  it("keeps the newest decision for each pair", async () => {
    await withTempDir(async (dir) => {
      const outbox = fileOutbox(dir, fixedNow);
      await outbox.saveDecision("d_1", { pairId: "contact:c_203+c_204", reasons: ["older"], keepId: "c_203" });
      await outbox.saveDecision("d_2", { pairId: "account:a_101+a_102", reasons: ["billing"], keepId: "a_101" });
      await outbox.saveDecision("d_3", { pairId: "contact:c_203+c_204", reasons: ["more recent"], keepId: "c_204" });
      const latest = await outbox.latestDecisions();
      assert.equal(latest.size, 2);
      assert.equal(latest.get("contact:c_203+c_204")!.keepId, "c_204");
      assert.equal(latest.get("account:a_101+a_102")!.id, "d_2");
    });
  });

  it("stores the weekly summary in its own file", async () => {
    await withTempDir(async (dir) => {
      const outbox = fileOutbox(dir, fixedNow);
      const counts = {
        contacts: 11,
        accounts: 6,
        duplicateContactPairs: 5,
        duplicateAccountPairs: 2,
        pairsAlreadyMerged: 0,
        recordsWithMissingFields: 5,
        recordsWithInvalidFields: 1,
        contactsWithUnknownAccount: 0,
        recordsWithOwnerProblems: 3,
      };
      const summary = { highlights: ["One"], summary: "Short.", counts, decisions: [] };
      const { outcome, record } = await outbox.saveSummary("s_1", summary);
      assert.equal(outcome, "recorded");
      assert.equal(record.status, "recorded");
      assert.equal((await outbox.saveSummary("s_1", { ...summary, counts: { ...counts } })).outcome, "already_recorded");
      assert.deepEqual(await readJsonLines(join(dir, "crm-hygiene-summaries.jsonl")), [record]);
      assert.deepEqual(await readJsonLines(join(dir, "crm-hygiene-writes.jsonl")), []);
    });
  });
});

describe("latestByPair", () => {
  it("lets later records win", () => {
    const rows: MergeDecisionRecord[] = [
      { id: "1", recordedAt: "t1", pairId: "p", reasons: ["a"], keepId: "x" },
      { id: "2", recordedAt: "t2", pairId: "p", reasons: ["b"], keepId: "y" },
    ];
    assert.equal(latestByPair(rows).get("p")!.id, "2");
  });
});
