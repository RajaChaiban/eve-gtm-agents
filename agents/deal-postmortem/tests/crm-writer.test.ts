import assert from "node:assert/strict";
import { appendFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { buildRecord, fileCrmWriter, readOutbox } from "../agent/lib/crm-writer.ts";
import type { LossReasonUpdate } from "../agent/lib/crm-writer.ts";

const update: LossReasonUpdate = {
  opportunityId: "OPP-1003",
  account: "Marlowe Health Tech",
  previousReason: "competitor",
  newReason: "champion_left",
  evidence: [{ sourceId: "OPP-1003-E1", quote: "Friday is my last day at Marlowe." }],
  note: "The champion left and her replacement paused all vendor projects.",
};
const fixedNow = () => new Date("2026-06-01T09:00:00.000Z");

async function withTempFile(run: (path: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "deal-postmortem-outbox-"));
  try {
    await run(join(dir, "nested", "outbox.jsonl"));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

describe("crm writer", () => {
  it("builds a record without touching disk", () => {
    assert.deepEqual(buildRecord("call_1", update, fixedNow()), {
      id: "call_1",
      status: "recorded",
      recordedAt: "2026-06-01T09:00:00.000Z",
      ...update,
    });
  });

  it("reads a missing file as empty", async () => {
    await withTempFile(async (path) => {
      assert.deepEqual(await readOutbox(path), []);
    });
  });

  it("appends one JSON line per write and creates the folder", async () => {
    await withTempFile(async (path) => {
      const writer = fileCrmWriter(path, fixedNow);
      const first = await writer.updateLossReason("s1:call_1", update);
      assert.equal(first.outcome, "recorded");
      await writer.updateLossReason("s1:call_2", { ...update, opportunityId: "OPP-1004", newReason: "missing_feature" });
      const records = await readOutbox(path);
      assert.deepEqual(records[0], first.record);
      assert.deepEqual(
        records.map((record) => record.newReason),
        ["champion_left", "missing_feature"],
      );
    });
  });

  it("does not record a replayed call twice", async () => {
    await withTempFile(async (path) => {
      const writer = fileCrmWriter(path, fixedNow);
      const first = await writer.updateLossReason("s1:call_1", update);
      const again = await writer.updateLossReason("s1:call_1", update);
      assert.deepEqual(again, { outcome: "already_recorded", record: first.record });
      assert.equal((await readOutbox(path)).length, 1);
    });
  });

  it("refuses an id that already holds a different deal or reason, and writes nothing", async () => {
    await withTempFile(async (path) => {
      const writer = fileCrmWriter(path, fixedNow);
      const first = await writer.updateLossReason("call_1", update);
      const otherDeal = await writer.updateLossReason("call_1", {
        ...update,
        opportunityId: "OPP-1004",
        account: "Another Account",
        newReason: "missing_feature",
      });
      assert.deepEqual(otherDeal, { outcome: "conflict", record: first.record });
      const otherReason = await writer.updateLossReason("call_1", { ...update, newReason: "timing" });
      assert.equal(otherReason.outcome, "conflict");
      assert.equal((await readOutbox(path)).length, 1);
    });
  });

  it("does not write the reason a deal was already corrected to", async () => {
    await withTempFile(async (path) => {
      const writer = fileCrmWriter(path, fixedNow);
      const first = await writer.updateLossReason("s1:call_1", update);
      const second = await writer.updateLossReason("s2:call_1", update);
      assert.deepEqual(second, { outcome: "unchanged", record: first.record });
      assert.equal((await readOutbox(path)).length, 1);
    });
  });

  it("uses the latest recorded reason as the previous reason of a later correction", async () => {
    await withTempFile(async (path) => {
      const writer = fileCrmWriter(path, fixedNow);
      await writer.updateLossReason("s1:call_1", update);
      const second = await writer.updateLossReason("s2:call_1", { ...update, newReason: "timing" });
      assert.equal(second.outcome, "recorded");
      assert.equal(second.record.previousReason, "champion_left");
      // Back to the first value is a real change again, not a repeat.
      const third = await writer.updateLossReason("s3:call_1", update);
      assert.equal(third.outcome, "recorded");
      assert.equal(third.record.previousReason, "timing");
      assert.equal((await readOutbox(path)).length, 3);
    });
  });

  it("skips a damaged line instead of blocking later writes", async () => {
    await withTempFile(async (path) => {
      const writer = fileCrmWriter(path, fixedNow);
      await writer.updateLossReason("s1:call_1", update);
      // A write that was cut off: not JSON, and no line break at the end.
      await appendFile(path, 'null\n{"id":"s1:call_2","opportunityId":"OPP-10', "utf8");
      assert.equal((await readOutbox(path)).length, 1);
      const next = await writer.updateLossReason("s1:call_3", { ...update, opportunityId: "OPP-1004" });
      assert.equal(next.outcome, "recorded");
      assert.deepEqual(
        (await readOutbox(path)).map((record) => record.id),
        ["s1:call_1", "s1:call_3"],
      );
    });
  });
});
