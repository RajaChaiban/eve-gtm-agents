import assert from "node:assert/strict";
import { appendFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { buildRecord, defaultOutboxPath, fileOutbox, readOutbox } from "../agent/lib/outbox.ts";

const email = {
  to: "priya.raman@tallgrass.example",
  subject: "Re: Your 40-minute deploys",
  body: "Hi Priya",
  followUpNumber: 1,
  date: "2026-03-16",
};
const fixedNow = () => new Date("2026-03-16T10:00:00.000Z");

async function withTempFile(run: (path: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "follow-up-drafter-outbox-"));
  try {
    await run(join(dir, "nested", "outbox.jsonl"));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

describe("outbox", () => {
  it("builds a record without touching disk", () => {
    assert.deepEqual(buildRecord("s1:call_1", email, fixedNow()), {
      id: "s1:call_1",
      status: "recorded",
      recordedAt: "2026-03-16T10:00:00.000Z",
      ...email,
    });
  });

  it("reads a missing file as empty", async () => {
    await withTempFile(async (path) => {
      assert.deepEqual(await readOutbox(path), []);
      assert.deepEqual(await fileOutbox(path).read(), []);
    });
  });

  it("appends one JSON line per email and creates the folder", async () => {
    await withTempFile(async (path) => {
      const outbox = fileOutbox(path, fixedNow);
      const first = await outbox.append("s1:call_1", email);
      await outbox.append("s1:call_2", { ...email, subject: "Second" });
      const records = await outbox.read();
      assert.equal(first.outcome, "recorded");
      assert.deepEqual(records[0], first.record);
      assert.deepEqual(
        records.map((record) => record.subject),
        ["Re: Your 40-minute deploys", "Second"],
      );
    });
  });

  it("does not record a replay of the same id and email twice", async () => {
    await withTempFile(async (path) => {
      const outbox = fileOutbox(path, fixedNow);
      const first = await outbox.append("s1:call_1", email);
      const again = await outbox.append("s1:call_1", { ...email });
      assert.equal(again.outcome, "already_recorded");
      assert.deepEqual(again.record, first.record);
      assert.equal((await readOutbox(path)).length, 1);
    });
  });

  it("reports a conflict, and writes nothing, when an id repeats with a different email", async () => {
    await withTempFile(async (path) => {
      const outbox = fileOutbox(path, fixedNow);
      const first = await outbox.append("s1:call_1", email);
      for (const changed of [{ body: "changed" }, { to: "other@lead.example" }, { followUpNumber: 2 }]) {
        const other = await outbox.append("s1:call_1", { ...email, ...changed });
        assert.equal(other.outcome, "conflict", JSON.stringify(changed));
        assert.deepEqual(other.record, first.record);
      }
      assert.equal((await readOutbox(path)).length, 1);
    });
  });

  it("writes one record when the same id is appended several times at once", async () => {
    await withTempFile(async (path) => {
      const results = await Promise.all([1, 2, 3].map(() => fileOutbox(path, fixedNow).append("s1:call_1", email)));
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
      await outbox.append("s1:call_1", email);
      await appendFile(path, '{"id":"s1:call_2","status":"reco', "utf8");
      const third = await outbox.append("s1:call_3", { ...email, subject: "Third" });
      assert.equal(third.outcome, "recorded");
      assert.deepEqual(
        (await readOutbox(path)).map((record) => record.id),
        ["s1:call_1", "s1:call_3"],
      );
    });
  });

  it("skips lines that are JSON but not outbox records", async () => {
    await withTempFile(async (path) => {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, 'null\n42\n{"id":7}\n{"id":"x","to":"a@b.example"}\n', "utf8");
      assert.deepEqual(await readOutbox(path), []);
    });
  });

  it("treats an empty HARBOR_OUTBOX_PATH as unset", () => {
    const saved = process.env.HARBOR_OUTBOX_PATH;
    try {
      process.env.HARBOR_OUTBOX_PATH = "";
      assert.match(defaultOutboxPath(), /follow-up-drafter\.jsonl$/);
      process.env.HARBOR_OUTBOX_PATH = "  ";
      assert.match(defaultOutboxPath(), /follow-up-drafter\.jsonl$/);
      process.env.HARBOR_OUTBOX_PATH = "custom.jsonl";
      assert.equal(defaultOutboxPath(), "custom.jsonl");
    } finally {
      if (saved === undefined) delete process.env.HARBOR_OUTBOX_PATH;
      else process.env.HARBOR_OUTBOX_PATH = saved;
    }
  });
});
