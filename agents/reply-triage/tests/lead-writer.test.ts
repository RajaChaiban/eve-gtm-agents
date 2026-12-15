import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  buildSuppression,
  buildUpdate,
  fileLeadWriter,
  normalizeEmail,
  readJsonLines,
} from "../agent/lib/lead-writer.ts";
import type { LeadChange } from "../agent/lib/types.ts";

const fixedNow = () => new Date("2026-12-10T12:00:00.000Z");
const change: LeadChange = {
  leadEmail: "greta.holm@fernway.example",
  label: "unsubscribe",
  set: { status: "unsubscribed", sequenceState: "stopped", doNotContact: true, resumeOn: null },
  resumeSource: null,
  tasks: [],
  notes: [],
};

async function withTempDir(run: (dir: string) => Promise<void>): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), "reply-triage-"));
  try {
    await run(join(root, "nested", "outbox"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

describe("lead writer", () => {
  it("builds records without touching disk", () => {
    assert.equal(normalizeEmail("  Greta.Holm@Fernway.example "), "greta.holm@fernway.example");
    assert.deepEqual(buildSuppression("Greta.Holm@Fernway.example", "rpl_010", "why", fixedNow()), {
      email: "greta.holm@fernway.example",
      status: "suppressed",
      replyId: "rpl_010",
      reason: "why",
      recordedAt: "2026-12-10T12:00:00.000Z",
    });
    assert.deepEqual(buildUpdate("rpl_010", change, fixedNow()), {
      id: "rpl_010",
      status: "applied",
      appliedAt: "2026-12-10T12:00:00.000Z",
      change,
    });
  });

  it("reads a missing file as empty", async () => {
    await withTempDir(async (dir) => {
      assert.deepEqual(await readJsonLines(join(dir, "nothing.jsonl")), []);
      assert.equal(await fileLeadWriter(dir, fixedNow).isSuppressed("a@b.example"), false);
    });
  });

  it("suppresses an address once, whatever its case, and creates the folder", async () => {
    await withTempDir(async (dir) => {
      const writer = fileLeadWriter(dir, fixedNow);
      const first = await writer.suppress("Greta.Holm@Fernway.example", "rpl_010", "first");
      const again = await writer.suppress("greta.holm@fernway.example", "rpl_099", "second");
      assert.deepEqual(again, first);
      assert.equal(await writer.isSuppressed("GRETA.HOLM@fernway.example"), true);
      assert.equal(await writer.isSuppressed("someone.else@fernway.example"), false);
      assert.equal((await readJsonLines(join(dir, "reply-triage-suppressions.jsonl"))).length, 1);
    });
  });

  it("applies the same change for a reply once, however often it is replayed", async () => {
    await withTempDir(async (dir) => {
      const writer = fileLeadWriter(dir, fixedNow);
      const first = await writer.applyUpdate("rpl_010", change);
      const again = await writer.applyUpdate("rpl_010", structuredClone(change));
      await writer.applyUpdate("rpl_011", change);
      assert.equal(first.alreadyApplied, false);
      assert.equal(again.alreadyApplied, true);
      assert.deepEqual(again.record, first.record);
      const records = await readJsonLines<{ id: string }>(join(dir, "reply-triage-lead-updates.jsonl"));
      assert.deepEqual(
        records.map((record) => record.id),
        ["rpl_010", "rpl_011"],
      );
    });
  });

  it("records a different change for the same reply as superseding the last one", async () => {
    await withTempDir(async (dir) => {
      const writer = fileLeadWriter(dir, fixedNow);
      await writer.applyUpdate("rpl_004", { ...change, label: "not_interested" });
      const corrected = await writer.applyUpdate("rpl_004", { ...change, label: "interested" });
      assert.equal(corrected.alreadyApplied, false);
      assert.equal(corrected.record.change.label, "interested");
      assert.equal(corrected.record.supersedes, "not_interested");
      assert.equal((await readJsonLines(join(dir, "reply-triage-lead-updates.jsonl"))).length, 2);
    });
  });

  it("remembers the latest label accepted for each reply", async () => {
    await withTempDir(async (dir) => {
      const writer = fileLeadWriter(dir, fixedNow);
      assert.equal(await writer.latestLabel("rpl_004"), null);
      await writer.recordLabel("rpl_004", "not_interested", null);
      await writer.recordLabel("rpl_004", "interested", change);
      await writer.recordLabel("rpl_005", "out_of_office", null);
      const latest = await writer.latestLabel("rpl_004");
      assert.equal(latest?.label, "interested");
      assert.deepEqual(latest?.change, change);
    });
  });

  it("scopes the latest label and the label count to the session", async () => {
    await withTempDir(async (dir) => {
      const writer = fileLeadWriter(dir, fixedNow);
      await writer.recordLabel("rpl_004", "not_interested", null, "session-a");
      await writer.recordLabel("rpl_004", "interested", change, "session-b");
      await writer.recordLabel("rpl_004", "not_now", null, "session-b");
      assert.equal((await writer.latestLabel("rpl_004", "session-a"))?.label, "not_interested");
      assert.equal((await writer.latestLabel("rpl_004", "session-b"))?.label, "not_now");
      assert.equal(await writer.latestLabel("rpl_004", "session-c"), null);
      assert.equal(await writer.countLabels!("rpl_004", "session-a"), 1);
      assert.equal(await writer.countLabels!("rpl_004", "session-b"), 2);
      // Lines written with no session are their own scope.
      assert.equal(await writer.latestLabel("rpl_004"), null);
      assert.equal((await readJsonLines<{ sessionId?: string }>(join(dir, "reply-triage-labels.jsonl")))[0]?.sessionId, "session-a");
    });
  });

  it("keeps suppressions and updates apart: a suppression needs no update", async () => {
    await withTempDir(async (dir) => {
      const writer = fileLeadWriter(dir, fixedNow);
      await writer.suppress("greta.holm@fernway.example", "rpl_010", "opt-out");
      assert.deepEqual(await readJsonLines(join(dir, "reply-triage-lead-updates.jsonl")), []);
      assert.equal(await writer.isSuppressed("greta.holm@fernway.example"), true);
    });
  });
});
