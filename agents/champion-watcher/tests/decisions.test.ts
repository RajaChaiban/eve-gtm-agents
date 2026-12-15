// The decision record_assessment stores, and the email refusal built on it (the ch_015 case:
// a champion who soured must never get outreach, even where the rules alone allow it).

import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fixtureProvider } from "../agent/lib/fixture-provider.ts";
import {
  decideDecision,
  defaultStoreDir,
  fileDecisionLog,
  outreachDecisionProblem,
  outreachLock,
} from "../agent/lib/store.ts";
import type { DecisionRecord, NewDecision } from "../agent/lib/store.ts";
import { findChange } from "../agent/lib/watch.ts";

const KEY = "c1|MOVED|new.example";

function decision(overrides: Partial<NewDecision> = {}): NewDecision {
  return {
    id: "s1:call_1",
    championId: "c1",
    changeKey: KEY,
    action: "OUTREACH",
    reasons: ["Fits and no account."],
    outreachAllowed: true,
    ...overrides,
  };
}

function stored(overrides: Partial<NewDecision> = {}): DecisionRecord {
  return { ...decision(overrides), status: "recorded", recordedAt: "2026-12-09T08:00:00.000Z" };
}

describe("outreachLock", () => {
  it("is null with no decisions or only OUTREACH", () => {
    assert.equal(outreachLock([], "c1", KEY), null);
    assert.equal(outreachLock([stored()], "c1", KEY), null);
  });
  it("is set by an ALERT_ONLY for the same change", () => {
    const lock = stored({ action: "ALERT_ONLY", outreachAllowed: false });
    assert.equal(outreachLock([lock], "c1", KEY), lock);
  });
  it("is set for every change of a champion after a judgment ALERT_ONLY (OUTREACH was allowed)", () => {
    const judged = stored({ action: "ALERT_ONLY", changeKey: "c1|MOVED|old-move.example" });
    assert.equal(outreachLock([judged], "C1 ", KEY), judged);
  });
  it("is not set by an ALERT_ONLY the rules forced on another change, or by another champion", () => {
    const forced = stored({ action: "ALERT_ONLY", outreachAllowed: false, changeKey: "c1|PROMOTED|old.example|cto" });
    assert.equal(outreachLock([forced], "c1", KEY), null);
    const other = stored({ action: "ALERT_ONLY", championId: "c2", changeKey: "c2|MOVED|new.example" });
    assert.equal(outreachLock([other], "c1", KEY), null);
  });
});

describe("decideDecision", () => {
  it("writes a first decision", () => {
    assert.equal(decideDecision([], decision()), null);
  });
  it("refuses OUTREACH after ALERT_ONLY for the same change", () => {
    const records = [stored({ action: "ALERT_ONLY" })];
    const result = decideDecision(records, decision({ id: "s2:call_1" }));
    assert.equal(result?.outcome, "locked");
    assert.equal(result?.decision.action, "ALERT_ONLY");
  });
  it("lets OUTREACH be changed to ALERT_ONLY", () => {
    assert.equal(decideDecision([stored()], decision({ id: "s1:call_2", action: "ALERT_ONLY" })), null);
  });
  it("returns the earlier record for a replayed step", () => {
    assert.equal(decideDecision([stored()], decision())?.outcome, "already_recorded");
  });
});

describe("outreachDecisionProblem", () => {
  it("asks for record_assessment when no OUTREACH is recorded", () => {
    assert.match(outreachDecisionProblem([], "c1", KEY) ?? "", /record_assessment first/);
    const forOtherChange = stored({ changeKey: "c1|MOVED|other.example" });
    assert.match(outreachDecisionProblem([forOtherChange], "c1", KEY) ?? "", /record_assessment first/);
  });
  it("allows an email after a recorded OUTREACH", () => {
    assert.equal(outreachDecisionProblem([stored()], "c1", KEY), null);
  });
  it("refuses once ALERT_ONLY is recorded, even after an earlier OUTREACH", () => {
    const records = [stored(), stored({ id: "s1:call_2", action: "ALERT_ONLY", reasons: ["She soured on Harbor."] })];
    const problem = outreachDecisionProblem(records, "c1", KEY) ?? "";
    assert.match(problem, /ALERT_ONLY was recorded/);
    assert.match(problem, /She soured on Harbor\./);
  });
});

describe("fileDecisionLog", () => {
  it("persists decisions across instances, so a later session is locked too", async () => {
    const dir = await mkdtemp(join(tmpdir(), "cw-decisions-"));
    try {
      const path = join(dir, "decisions.jsonl");
      const now = () => new Date("2026-12-09T08:00:00Z");
      const first = await fileDecisionLog(path, now).record(decision({ action: "ALERT_ONLY" }));
      assert.equal(first.outcome, "recorded");
      assert.equal(first.decision.recordedAt, "2026-12-09T08:00:00.000Z");

      // A new log object on the same file stands for a later session or run.
      const later = fileDecisionLog(path, now);
      const refused = await later.record(decision({ id: "s2:call_1" }));
      assert.equal(refused.outcome, "locked");
      assert.equal((await later.list()).length, 1);
      assert.equal((await readFile(path, "utf8")).trim().split("\n").length, 1);
      assert.equal((await later.record(decision({ action: "ALERT_ONLY" }))).outcome, "already_recorded");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("the store directory is read at call time", () => {
  it("follows CHAMPION_WATCHER_OUTBOX_DIR set after import, and falls back when it is blank", () => {
    const before = process.env.CHAMPION_WATCHER_OUTBOX_DIR;
    try {
      process.env.CHAMPION_WATCHER_OUTBOX_DIR = join(tmpdir(), "cw-run-1");
      assert.equal(defaultStoreDir(), join(tmpdir(), "cw-run-1"));
      process.env.CHAMPION_WATCHER_OUTBOX_DIR = "  ";
      assert.equal(defaultStoreDir(), join(process.cwd(), ".eve", "outbox"));
    } finally {
      if (before === undefined) delete process.env.CHAMPION_WATCHER_OUTBOX_DIR;
      else process.env.CHAMPION_WATCHER_OUTBOX_DIR = before;
    }
  });
});

describe("Beatrix (ch_015): the rules allow OUTREACH, the recorded judgment does not", () => {
  it("refuses an email once ALERT_ONLY is recorded for her", async () => {
    const change = await findChange(fixtureProvider, "ch_015");
    assert.ok(change.ok);
    const { report } = change;
    assert.deepEqual(report.allowedActions, ["OUTREACH", "ALERT_ONLY"]);
    const judged = stored({
      championId: report.championId,
      changeKey: report.changeKey,
      action: "ALERT_ONLY",
      outreachAllowed: true,
      reasons: ["Her notes say she regretted choosing Harbor."],
    });
    assert.match(outreachDecisionProblem([judged], report.championId, report.changeKey) ?? "", /ALERT_ONLY/);
    assert.equal(
      decideDecision([judged], decision({ id: "s9:call_1", championId: report.championId, changeKey: report.changeKey }))
        ?.outcome,
      "locked",
    );
  });
});
