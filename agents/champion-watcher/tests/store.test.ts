import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  buildOutboxRecord,
  buildReviewItem,
  fileOutbox,
  fileReviewQueue,
  handledKeys,
  readJsonl,
} from "../agent/lib/store.ts";
import type { NewAlert, NewEmail, NewReviewItem } from "../agent/lib/store.ts";

const alert: NewAlert = {
  id: "call_1",
  kind: "alert",
  championId: "ch_001",
  changeKey: "ch_001|MOVED|fernhill.example",
  to: ["lena.fischer@harbor.example"],
  facts: "Dana Whitlock moved.",
  text: "Dana moved to Fernhill.",
};
const email: NewEmail = {
  id: "call_2",
  kind: "email",
  championId: "ch_001",
  changeKey: alert.changeKey,
  to: "dana.whitlock@fernhill.example",
  subject: "Congratulations",
  body: "Hi Dana",
};
const draft: NewReviewItem = {
  id: alert.changeKey,
  championId: "ch_001",
  changeKey: alert.changeKey,
  facts: alert.facts,
  alertText: alert.text,
  email: { to: email.to, subject: email.subject, body: email.body },
};
const stamp = "2026-12-10T07:00:00.000Z";
const fixedNow = () => new Date(stamp);

async function withTempDir(run: (dir: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "champion-watcher-store-"));
  try {
    await run(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

describe("pure helpers", () => {
  it("builds records without touching disk", () => {
    assert.deepEqual(buildOutboxRecord(alert, fixedNow()), { ...alert, status: "recorded", recordedAt: stamp });
    assert.deepEqual(buildReviewItem(draft, fixedNow()), { ...draft, status: "queued", queuedAt: stamp });
  });
  it("collects handled change keys per kind", () => {
    const records = [
      buildOutboxRecord(alert, fixedNow()),
      buildOutboxRecord({ ...email, changeKey: "other" }, fixedNow()),
    ];
    assert.deepEqual([...handledKeys(records, "alert")], [alert.changeKey]);
    assert.deepEqual([...handledKeys(records, "email")], ["other"]);
    assert.equal(handledKeys([], "alert").size, 0);
  });
});

describe("file outbox", () => {
  it("reads a missing file as empty", async () => {
    await withTempDir(async (dir) => {
      assert.deepEqual(await readJsonl(join(dir, "none.jsonl")), []);
      assert.deepEqual(await fileOutbox(join(dir, "none.jsonl")).list(), []);
    });
  });
  it("appends one JSON line per record and creates the folder", async () => {
    await withTempDir(async (dir) => {
      const outbox = fileOutbox(join(dir, "nested", "outbox.jsonl"), fixedNow);
      const first = await outbox.append(alert);
      assert.equal(first.outcome, "recorded");
      await outbox.append(email);
      const records = await outbox.list();
      assert.deepEqual(records[0], first.record);
      assert.deepEqual(
        records.map((record) => record.kind),
        ["alert", "email"],
      );
    });
  });
  it("does not record the same id twice", async () => {
    await withTempDir(async (dir) => {
      const outbox = fileOutbox(join(dir, "outbox.jsonl"), fixedNow);
      const first = await outbox.append(alert);
      const again = await outbox.append({ ...alert, text: "changed" });
      assert.equal(again.outcome, "conflict");
      assert.deepEqual(again.record, first.record);
      assert.equal((await outbox.list()).length, 1);
    });
  });
  it("keeps an alert and an email for the same change apart", async () => {
    await withTempDir(async (dir) => {
      const outbox = fileOutbox(join(dir, "outbox.jsonl"), fixedNow);
      await outbox.append(alert);
      assert.equal((await outbox.append(email)).outcome, "recorded");
      assert.equal((await outbox.append({ ...email, id: "call_3" })).outcome, "duplicate_change");
    });
  });
});

describe("file review queue", () => {
  it("queues a draft once per change", async () => {
    await withTempDir(async (dir) => {
      const queue = fileReviewQueue(join(dir, "nested", "review.jsonl"), fixedNow);
      const first = await queue.add(draft);
      assert.equal(first.outcome, "queued");
      assert.equal(first.item.status, "queued");
      const again = await queue.add({ ...draft, alertText: "rewritten" });
      assert.equal(again.outcome, "conflict");
      assert.equal(again.item.alertText, alert.text);
      assert.equal((await queue.list()).length, 1);
    });
  });
  it("keeps an alert-only draft with a null email", async () => {
    await withTempDir(async (dir) => {
      const queue = fileReviewQueue(join(dir, "review.jsonl"), fixedNow);
      await queue.add({ ...draft, email: null });
      assert.equal((await queue.list())[0]!.email, null);
    });
  });
});
