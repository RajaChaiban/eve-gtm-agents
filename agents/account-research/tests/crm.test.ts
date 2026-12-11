import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { buildRecord, fileCrmNotes, readNotes } from "../agent/lib/crm.ts";
import type { CrmNote } from "../agent/lib/types.ts";

const note: CrmNote = {
  accountDomain: "tallgrass.example",
  accountName: "Tallgrass Software",
  fit: "STRONG",
  body: "Account research brief: Tallgrass Software (tallgrass.example)",
  sourceIds: ["TG-F1", "TG-N2"],
  warnings: [],
};
const fixedNow = () => new Date("2026-06-01T10:00:00.000Z");

async function withTempFile(run: (path: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "account-research-notes-"));
  try {
    await run(join(dir, "nested", "notes.jsonl"));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

describe("crm notes", () => {
  it("builds a record without touching disk", () => {
    assert.deepEqual(buildRecord("call_1", note, fixedNow()), {
      id: "call_1",
      status: "recorded",
      recordedAt: "2026-06-01T10:00:00.000Z",
      ...note,
    });
  });

  it("reads a missing file as empty", async () => {
    await withTempFile(async (path) => {
      assert.deepEqual(await readNotes(path), []);
    });
  });

  it("appends one JSON line per note and creates the folder", async () => {
    await withTempFile(async (path) => {
      const notes = fileCrmNotes(path, fixedNow);
      const { record: first } = await notes.append("call_1", note);
      await notes.append("call_2", { ...note, accountDomain: "corvidhealth.example" });
      const records = await readNotes(path);
      assert.deepEqual(records[0], first);
      assert.deepEqual(
        records.map((record) => record.accountDomain),
        ["tallgrass.example", "corvidhealth.example"],
      );
    });
  });

  it("does not record the same id twice", async () => {
    await withTempFile(async (path) => {
      const notes = fileCrmNotes(path, fixedNow);
      const first = await notes.append("call_1", note);
      const again = await notes.append("call_1", note);
      assert.equal(first.outcome, "recorded");
      assert.deepEqual(again, { outcome: "already_recorded", record: first.record });
      assert.equal((await readNotes(path)).length, 1);
    });
  });
});
