import assert from "node:assert/strict";
import { appendFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { buildRecord, defaultOutboxPath, fileOutbox, readOutbox } from "../agent/lib/outbox.ts";

const email = {
  to: "priya.raman@tallgrass.example",
  leadId: "lead_aaaaaaaaaaaa",
  subject: "Faster deploys",
  body: "Hi Priya",
};
const otherLead = { ...email, leadId: "lead_bbbbbbbbbbbb" };
const fixedNow = () => new Date("2026-01-05T10:00:00.000Z");

async function withTempFile(run: (path: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "lead-qualifier-outbox-"));
  try {
    await run(join(dir, "nested", "outbox.jsonl"));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

describe("outbox", () => {
  it("builds a record without touching disk", () => {
    assert.deepEqual(buildRecord("call_1", email, fixedNow()), {
      id: "call_1",
      status: "recorded",
      recordedAt: "2026-01-05T10:00:00.000Z",
      ...email,
    });
  });

  it("reads a missing file as empty", async () => {
    await withTempFile(async (path) => {
      assert.deepEqual(await readOutbox(path), []);
    });
  });

  it("appends one JSON line per email and creates the folder", async () => {
    await withTempFile(async (path) => {
      const outbox = fileOutbox(path, fixedNow);
      const first = await outbox.append("call_1", email);
      await outbox.append("call_2", { ...otherLead, subject: "Second" });
      const records = await readOutbox(path);
      assert.equal(first.outcome, "recorded");
      assert.deepEqual(records[0], first.record);
      assert.deepEqual(
        records.map((record) => record.subject),
        ["Faster deploys", "Second"],
      );
    });
  });

  it("does not record a replay of the same id and email twice", async () => {
    await withTempFile(async (path) => {
      const outbox = fileOutbox(path, fixedNow);
      const first = await outbox.append("call_1", email);
      const again = await outbox.append("call_1", { ...email });
      assert.equal(again.outcome, "already_recorded");
      assert.deepEqual(again.record, first.record);
      assert.equal((await readOutbox(path)).length, 1);
    });
  });

  it("reports a conflict when an id repeats with a different email", async () => {
    await withTempFile(async (path) => {
      const outbox = fileOutbox(path, fixedNow);
      const first = await outbox.append("call_1", email);
      const other = await outbox.append("call_1", { ...email, to: "leo.brandt@signalforge.example" });
      assert.equal(other.outcome, "conflict");
      assert.deepEqual(other.record, first.record);
      assert.equal((await readOutbox(path)).length, 1);
    });
  });

  it("refuses a second email to a lead that already has one, under a new id", async () => {
    await withTempFile(async (path) => {
      const outbox = fileOutbox(path, fixedNow);
      const first = await outbox.append("call_1", email);
      const second = await outbox.append("call_2", { ...email, subject: "Following up" });
      assert.equal(second.outcome, "lead_already_recorded");
      assert.deepEqual(second.record, first.record);
      assert.equal((await readOutbox(path)).length, 1);
      assert.deepEqual(await outbox.findByLead(email.leadId), first.record);
      assert.equal(await outbox.findByLead(otherLead.leadId), undefined);
    });
  });

  it("records one email when two calls for the same lead append at once", async () => {
    await withTempFile(async (path) => {
      const results = await Promise.all(
        ["call_1", "call_2"].map((id) => fileOutbox(path, fixedNow).append(id, email)),
      );
      assert.deepEqual(results.map((result) => result.outcome).sort(), ["lead_already_recorded", "recorded"]);
      assert.equal((await readOutbox(path)).length, 1);
    });
  });

  it("writes one record when the same id is appended several times at once", async () => {
    await withTempFile(async (path) => {
      // Separate fileOutbox objects, as send_email makes one per call.
      const results = await Promise.all(
        [1, 2, 3].map(() => fileOutbox(path, fixedNow).append("call_1", email)),
      );
      assert.deepEqual(results.map((result) => result.outcome).sort(), [
        "already_recorded",
        "already_recorded",
        "recorded",
      ]);
      assert.equal((await readOutbox(path)).length, 1);
    });
  });

  it("skips a damaged line and keeps appending after it", async () => {
    await withTempFile(async (path) => {
      const outbox = fileOutbox(path, fixedNow);
      await outbox.append("call_1", email);
      // A write that was cut off: no closing brace and no newline.
      await appendFile(path, '{"id":"call_2","status":"reco', "utf8");
      const third = await outbox.append("call_3", { ...otherLead, subject: "Third" });
      assert.equal(third.outcome, "recorded");
      assert.deepEqual(
        (await readOutbox(path)).map((record) => record.id),
        ["call_1", "call_3"],
      );
    });
  });

  it("skips lines that are JSON but not outbox records", async () => {
    await withTempFile(async (path) => {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, 'null\n42\n{"id":7}\n', "utf8");
      assert.deepEqual(await readOutbox(path), []);
    });
  });

  it("treats an empty HARBOR_OUTBOX_PATH as unset", () => {
    const saved = process.env.HARBOR_OUTBOX_PATH;
    try {
      process.env.HARBOR_OUTBOX_PATH = "";
      assert.match(defaultOutboxPath(), /lead-qualifier\.jsonl$/);
      process.env.HARBOR_OUTBOX_PATH = "  ";
      assert.match(defaultOutboxPath(), /lead-qualifier\.jsonl$/);
      process.env.HARBOR_OUTBOX_PATH = "custom.jsonl";
      assert.equal(defaultOutboxPath(), "custom.jsonl");
    } finally {
      if (saved === undefined) delete process.env.HARBOR_OUTBOX_PATH;
      else process.env.HARBOR_OUTBOX_PATH = saved;
    }
  });
});
