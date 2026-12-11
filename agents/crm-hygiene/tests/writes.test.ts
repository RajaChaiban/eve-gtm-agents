// The checked writes behind merge_records and update_record_field, against the
// fixture CRM and a throwaway outbox folder.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { loadCurrent } from "../agent/lib/current.ts";
import { fileOutbox, readJsonLines, type HygieneOutbox } from "../agent/lib/outbox.ts";
import { recordFieldUpdate, recordMerge } from "../agent/lib/writes.ts";

const fixedNow = () => new Date("2026-12-07T07:00:00.000Z");

async function withOutbox(run: (outbox: HygieneOutbox, dir: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "crm-hygiene-writes-"));
  try {
    await run(fileOutbox(dir, fixedNow), dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const farahOwnsA103 = {
  kind: "account" as const,
  id: "a_103",
  field: "ownerId",
  value: "u_farah",
  reason: "Farah took over Brightwell.",
};

describe("recorded field updates", () => {
  it("are applied to every later scan: a fixed owner is no longer flagged", async () => {
    await withOutbox(async (outbox) => {
      const before = (await loadCurrent(outbox)).scan;
      assert.ok(before.ownerProblems.some((p) => p.id === "a_103"));
      const result = await recordFieldUpdate(outbox, "s:call_1", farahOwnsA103);
      assert.equal(result.outcome, "recorded");
      const after = await loadCurrent(outbox);
      assert.ok(!after.scan.ownerProblems.some((p) => p.id === "a_103"));
      assert.equal(after.scan.counts.recordsWithOwnerProblems, before.counts.recordsWithOwnerProblems - 1);
      assert.equal(after.live.accounts.find((a) => a.id === "a_103")!.ownerId, "u_farah");
    });
  });

  it("are applied to every later scan: a filled field is no longer missing", async () => {
    await withOutbox(async (outbox) => {
      const result = await recordFieldUpdate(outbox, "s:call_1", {
        kind: "contact",
        id: "c_207",
        field: "email",
        value: " Dana.Whitlock@Northquay.example ",
        reason: "Dana gave it on a call.",
      });
      assert.equal(result.outcome, "recorded");
      const { scan, live } = await loadCurrent(outbox);
      assert.ok(!scan.missingFields.some((m) => m.id === "c_207"));
      assert.equal(live.contacts.find((c) => c.id === "c_207")!.email, "dana.whitlock@northquay.example");
    });
  });

  it("refuse a second update of a field that is fixed, and record nothing", async () => {
    await withOutbox(async (outbox, dir) => {
      await recordFieldUpdate(outbox, "s:call_1", farahOwnsA103);
      const again = await recordFieldUpdate(outbox, "s2:call_1", { ...farahOwnsA103, value: "u_ines" });
      assert.equal(again.outcome, "refused");
      assert.match(again.outcome === "refused" ? again.problem : "", /not flagged/);
      assert.equal((await readJsonLines(join(dir, "crm-hygiene-writes.jsonl"))).length, 1);
    });
  });

  it("report a replayed step as already recorded, not refused", async () => {
    await withOutbox(async (outbox) => {
      await recordFieldUpdate(outbox, "s:call_1", farahOwnsA103);
      const replay = await recordFieldUpdate(outbox, "s:call_1", farahOwnsA103);
      assert.equal(replay.outcome, "already_recorded");
    });
  });

  it("record only one of two conflicting updates made at the same time", async () => {
    await withOutbox(async (outbox, dir) => {
      const results = await Promise.all([
        recordFieldUpdate(outbox, "s1:call_1", farahOwnsA103),
        recordFieldUpdate(outbox, "s2:call_1", { ...farahOwnsA103, value: "u_ines" }),
      ]);
      assert.deepEqual(results.map((r) => r.outcome).sort(), ["recorded", "refused"]);
      assert.equal((await readJsonLines(join(dir, "crm-hygiene-writes.jsonl"))).length, 1);
    });
  });
});

describe("recordMerge", () => {
  const pairId = "contact:c_203+c_204";

  it("records an allowed merge with the discarded record worked out from the pair", async () => {
    await withOutbox(async (outbox) => {
      const result = await recordMerge(outbox, "s:call_1", { pairId, keepId: "c_204", reason: "Fuller and more recent." });
      assert.equal(result.outcome, "recorded");
      assert.deepEqual(
        (await outbox.recordedMerges()).map((m) => [m.kind, m.pairId, m.keepId, m.discardId]),
        [["contact", pairId, "c_204", "c_203"]],
      );
    });
  });

  it("refuses a merge the rules forbid and records nothing", async () => {
    await withOutbox(async (outbox) => {
      const result = await recordMerge(outbox, "s:call_1", { pairId: "contact:c_201+c_202", keepId: "c_202", reason: "r" });
      assert.equal(result.outcome, "refused");
      assert.deepEqual(await outbox.recordedMerges(), []);
    });
  });

  it("records only one of two opposite merges of one pair made at the same time", async () => {
    await withOutbox(async (outbox) => {
      const results = await Promise.all([
        recordMerge(outbox, "s1:call_1", { pairId, keepId: "c_203", reason: "Older." }),
        recordMerge(outbox, "s2:call_1", { pairId, keepId: "c_204", reason: "More recent." }),
      ]);
      assert.equal(results.filter((r) => r.outcome === "recorded").length, 1);
      assert.equal(results.filter((r) => r.outcome === "refused").length, 1);
      assert.equal((await outbox.recordedMerges()).length, 1);
    });
  });

  it("reports a replayed step as already recorded", async () => {
    await withOutbox(async (outbox) => {
      await recordMerge(outbox, "s:call_1", { pairId, keepId: "c_203", reason: "Older." });
      const replay = await recordMerge(outbox, "s:call_1", { pairId, keepId: "c_203", reason: "Older." });
      assert.equal(replay.outcome, "already_recorded");
    });
  });
});
