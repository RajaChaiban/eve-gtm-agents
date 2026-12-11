// One test per defect an independent review found. Each of these failed before the fix.

import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fixtureProvider } from "../agent/lib/fixture-provider.ts";
import { CHAMPIONS } from "../agent/lib/fixtures.ts";
import type { ChampionDataProvider } from "../agent/lib/providers.ts";
import {
  buildChangeReport,
  canonicalTitle,
  changeKey,
  compareEmployment,
  isBuyerTitle,
  nextStep,
  normalizeDomain,
  sameTitle,
  scheduledRunRefusal,
  seniorityRank,
} from "../agent/lib/rules.ts";
import { buildOutboxRecord, decideAppend, earlierChangeRecord, fileOutbox, fileReviewQueue } from "../agent/lib/store.ts";
import type { NewAlert, NewReviewItem } from "../agent/lib/store.ts";
import { runCheck } from "../agent/lib/watch.ts";
import type { Champion, CompanyProfile, Employment } from "../agent/lib/types.ts";

const champion: Champion = {
  id: "c1",
  name: "Dana Whitlock",
  company: { name: "Old Co", domain: "old.example" },
  title: "Engineering Manager",
  lastCheckedAt: "2026-11-02",
  accountOwner: { name: "Lena Fischer", email: "lena.fischer@harbor.example" },
  relationshipNotes: "Led the rollout.",
};

function employed(overrides: Partial<Employment> = {}): Employment {
  return {
    personId: "c1",
    company: { name: "New Co", domain: "new.example" },
    title: "VP Engineering",
    workEmail: "dana.whitlock@new.example",
    observedAt: "2026-12-08",
    ...overrides,
  };
}

const atOldCo = (domain: string, title: string | null = "Engineering Manager") =>
  employed({ company: { name: "Old Co", domain }, title });

const fits: CompanyProfile = {
  name: "New Co",
  domain: "new.example",
  employees: 340,
  businessModel: "B2B",
  sellsSoftware: true,
  hasWebProduct: true,
  description: "Scheduling software for clinics.",
};

describe("stale or unreadable observations are not changes", () => {
  it("does not report a move the source saw before the last check", () => {
    assert.equal(compareEmployment(champion, employed({ observedAt: "2025-01-01" })), "STALE_SOURCE");
  });
  it("accepts an observation on or after the last check", () => {
    assert.equal(compareEmployment(champion, employed({ observedAt: "2026-11-02" })), "MOVED");
    assert.equal(compareEmployment(champion, employed({ observedAt: "2026-11-03T09:30:00Z" })), "MOVED");
  });
  it("does not trust a date it cannot read", () => {
    for (const observedAt of ["", "last week", "08/12/2026", "2026-13-45"]) {
      assert.equal(compareEmployment(champion, employed({ observedAt })), "STALE_SOURCE", observedAt);
    }
    const noCheckDate = { ...champion, lastCheckedAt: "unknown" };
    assert.equal(compareEmployment(noCheckDate, employed()), "STALE_SOURCE");
  });
});

describe("domain spelling does not create a move", () => {
  it("strips a trailing dot, a port and a mailbox", () => {
    assert.equal(normalizeDomain("old.example."), "old.example");
    assert.equal(normalizeDomain("old.example:443"), "old.example");
    assert.equal(normalizeDomain("https://www.old.example:8443/about?x=1"), "old.example");
    assert.equal(normalizeDomain("dana@old.example"), "old.example");
  });
  it("treats the same company under another spelling or a subdomain as unchanged", () => {
    for (const domain of ["old.example.", "OLD.example:443", "eu.old.example"]) {
      assert.equal(compareEmployment(champion, atOldCo(domain)), "UNCHANGED", domain);
    }
  });
  it("does not report a move to a company with no domain", () => {
    assert.equal(compareEmployment(champion, atOldCo("")), "NO_COMPANY_DOMAIN");
    assert.equal(compareEmployment(champion, atOldCo("  ")), "NO_COMPANY_DOMAIN");
  });
});

describe("title spelling does not create a promotion", () => {
  it("reads initialisms, hyphens, slashes and 'Eng' as the same title", () => {
    for (const title of ["V.P. Engineering", "VP - Engineering", "VP of Eng", "VP/Engineering", "V.P., Eng."]) {
      assert.equal(sameTitle("VP Engineering", title), true, title);
    }
    assert.equal(canonicalTitle("C.T.O."), "cto");
    assert.equal(canonicalTitle("Sr. Engineering Manager"), "senior engineering manager");
  });
  it("treats a blank title as unknown, not as a change", () => {
    assert.equal(compareEmployment(champion, atOldCo("old.example", "  ")), "UNCHANGED");
  });
  it("does not rank a support role by the executive it serves", () => {
    for (const title of ["Executive Assistant to the CTO", "Chief of Staff", "Advisor to the CEO", "Office of the CTO"]) {
      assert.equal(seniorityRank(title), 0, title);
      assert.equal(isBuyerTitle(title), false, title);
    }
    assert.equal(
      compareEmployment(champion, atOldCo("old.example", "Executive Assistant to the CTO")),
      "TITLE_CHANGED",
    );
  });
});

describe("outreach goes only to a mailbox at the new company", () => {
  const moved = (employment: Employment, profile: CompanyProfile | null = fits) =>
    buildChangeReport(champion, employment, "MOVED", { profile, account: null });

  it("blocks OUTREACH when the work email is still at another domain", () => {
    const report = moved(employed({ workEmail: "dana.whitlock@old.example" }));
    assert.deepEqual(report.allowedActions, ["ALERT_ONLY"]);
    assert.match(report.outreachBlockers.join(" "), /old\.example/);
  });
  it("accepts a mailbox on a subdomain of the new company", () => {
    assert.deepEqual(moved(employed({ workEmail: "dana@mail.new.example" })).outreachBlockers, []);
  });
  it("blocks OUTREACH for a move to Harbor itself", () => {
    const report = moved(
      employed({ company: { name: "Harbor", domain: "harbor.example" }, workEmail: "dana@harbor.example" }),
      { ...fits, name: "Harbor", domain: "harbor.example" },
    );
    assert.deepEqual(report.allowedActions, ["ALERT_ONLY"]);
    assert.match(report.outreachBlockers.join(" "), /Harbor itself/);
  });
});

describe("one key per change", () => {
  it("keeps the key of a move when the source fills in or changes the title", () => {
    const key = changeKey("c1", "MOVED", employed({ title: null }));
    assert.equal(key, "c1|MOVED|new.example");
    assert.equal(changeKey("c1", "MOVED", employed({ title: "CTO" })), key);
    assert.equal(changeKey("c1", "MOVED", employed({ title: "CTO & Co-founder" })), key);
  });
  it("still keys a promotion on the new title", () => {
    const up = (title: string) => changeKey("c1", "PROMOTED", atOldCo("old.example", title));
    assert.equal(up("Director of Engineering"), "c1|PROMOTED|old.example|director engineering");
    assert.notEqual(up("Director of Engineering"), up("VP Engineering"));
  });
});

describe("outbox ids", () => {
  const alert: NewAlert = {
    id: "session_a:call_1",
    kind: "alert",
    championId: "c1",
    changeKey: "c1|MOVED|new.example",
    to: ["lena.fischer@harbor.example"],
    facts: "Dana moved.",
    text: "Dana moved to New Co.",
  };

  async function withOutbox(run: (outbox: ReturnType<typeof fileOutbox>) => Promise<void>): Promise<void> {
    const dir = await mkdtemp(join(tmpdir(), "champion-watcher-regress-"));
    try {
      await run(fileOutbox(join(dir, "outbox.jsonl")));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  it("reports a conflict when one id is used for a different alert", async () => {
    await withOutbox(async (outbox) => {
      await outbox.append(alert);
      const other = await outbox.append({ ...alert, championId: "c2", changeKey: "c2|MOVED|new.example" });
      assert.equal(other.outcome, "conflict");
      assert.equal(other.record.championId, "c1");
      assert.equal((await outbox.list()).length, 1);
    });
  });
  it("accepts a replay of the same call as already recorded", async () => {
    await withOutbox(async (outbox) => {
      const first = await outbox.append(alert);
      const replay = await outbox.append(alert);
      assert.equal(first.outcome, "recorded");
      assert.equal(replay.outcome, "already_recorded");
      assert.deepEqual(replay.record, first.record);
      assert.equal((await outbox.list()).length, 1);
    });
  });
  it("refuses a second alert for the same change from another call", async () => {
    await withOutbox(async (outbox) => {
      await outbox.append(alert);
      const second = await outbox.append({ ...alert, id: "session_b:call_1", text: "Again." });
      assert.equal(second.outcome, "duplicate_change");
      assert.equal((await outbox.list()).length, 1);
    });
  });
  it("writes one line when the same id is appended three times at once", async () => {
    await withOutbox(async (outbox) => {
      await Promise.all([outbox.append(alert), outbox.append(alert), outbox.append(alert)]);
      assert.equal((await outbox.list()).length, 1);
    });
  });
  it("skips a line that was cut off instead of failing every later read", async () => {
    const dir = await mkdtemp(join(tmpdir(), "champion-watcher-regress-"));
    try {
      const path = join(dir, "outbox.jsonl");
      await writeFile(path, '{"id":"broken","kind":"al', "utf8");
      const outbox = fileOutbox(path);
      assert.equal((await outbox.append(alert)).outcome, "recorded");
      assert.deepEqual(
        (await outbox.list()).map((record) => record.id),
        [alert.id],
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("review queue keeps one draft per change", () => {
  const draft: NewReviewItem = {
    id: "c1|MOVED|new.example",
    championId: "c1",
    changeKey: "c1|MOVED|new.example",
    facts: "Dana moved.",
    alertText: "Dana moved to New Co.",
    email: null,
  };

  it("does not report a different draft for a queued change as accepted", async () => {
    const dir = await mkdtemp(join(tmpdir(), "champion-watcher-regress-"));
    try {
      const queue = fileReviewQueue(join(dir, "review.jsonl"));
      assert.equal((await queue.add(draft)).outcome, "queued");
      assert.equal((await queue.add(draft)).outcome, "already_queued");
      const revised = await queue.add({ ...draft, alertText: "Revised." });
      assert.equal(revised.outcome, "conflict");
      assert.equal(revised.item.alertText, draft.alertText);
      await Promise.all([queue.add(draft), queue.add(draft)]);
      assert.equal((await queue.list()).length, 1);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("one change per champion id", () => {
  it("checks a champion listed twice by the provider only once", async () => {
    const twice: ChampionDataProvider = {
      ...fixtureProvider,
      listChampions: async () => [CHAMPIONS[0]!, CHAMPIONS[0]!],
    };
    const result = await runCheck(twice, { mode: "interactive" });
    assert.equal(result.changes.length, 1);
    assert.deepEqual(
      result.skipped.map((entry) => entry.reason),
      ["DUPLICATE_ID"],
    );
  });
});

describe("standard title abbreviations are ranked, not treated as unknown", () => {
  it("ranks EVP, Dir. and Mgr", () => {
    assert.equal(seniorityRank("EVP Engineering"), 8);
    assert.equal(seniorityRank("Executive Vice President, Engineering"), 8);
    assert.equal(seniorityRank("Dir. of Engineering"), 5);
    assert.equal(seniorityRank("Engineering Mgr"), 3);
    assert.equal(seniorityRank("Sr. Mgr, Engineering"), 4);
  });
  it("reports a promotion to an abbreviated title", () => {
    assert.equal(compareEmployment(champion, atOldCo("old.example", "EVP Engineering")), "PROMOTED");
    const mgr = { ...champion, title: "Engineering Mgr" };
    assert.equal(compareEmployment(mgr, atOldCo("old.example", "Dir. of Engineering")), "PROMOTED");
    assert.equal(sameTitle("Engineering Mgr", "Engineering Manager"), true);
  });
  it("keeps EVP distinct from SVP and does not rank a role serving an EVP", () => {
    assert.equal(sameTitle("EVP Engineering", "SVP Engineering"), false);
    assert.equal(seniorityRank("Executive Assistant to the EVP"), 0);
  });
});

describe("the approval policy refuses before a person is asked", () => {
  const alert: NewAlert = {
    id: "session_a:call_1",
    kind: "alert",
    championId: "c1",
    changeKey: "c1|MOVED|new.example",
    to: ["lena.fischer@harbor.example"],
    facts: "Dana moved.",
    text: "Dana moved to New Co.",
  };

  it("finds an earlier record of the same change written by another call", () => {
    const records = [buildOutboxRecord(alert, new Date("2026-12-09T08:00:00Z"))];
    const earlier = earlierChangeRecord(records, "alert", alert.changeKey, "session_b:call_7");
    assert.equal(earlier?.id, alert.id);
    // The policy's verdict matches what execute would get from decideAppend after approval.
    assert.equal(decideAppend(records, { ...alert, id: "session_b:call_7" })?.outcome, "duplicate_change");
  });
  it("lets the same call through again (the post-approval recheck and a replayed step)", () => {
    const records = [buildOutboxRecord(alert, new Date("2026-12-09T08:00:00Z"))];
    assert.equal(earlierChangeRecord(records, "alert", alert.changeKey, alert.id), null);
  });
  it("ignores a record of another kind or another change", () => {
    const records = [buildOutboxRecord(alert, new Date("2026-12-09T08:00:00Z"))];
    assert.equal(earlierChangeRecord(records, "email", alert.changeKey, "x:y"), null);
    assert.equal(earlierChangeRecord(records, "alert", "c1|PROMOTED|old.example|cto", "x:y"), null);
  });
  it("refuses an approval tool in a scheduled run and points to queue_for_review", () => {
    assert.match(scheduledRunRefusal("scheduled") ?? "", /queue_for_review/);
    assert.equal(scheduledRunRefusal("interactive"), null);
  });
});

describe("the next step does not contradict a request to queue", () => {
  it("tells an interactive run to queue when the person asked for that", () => {
    for (const action of ["OUTREACH", "ALERT_ONLY"] as const) {
      assert.match(nextStep(action, "interactive"), /asked you to queue.*queue_for_review/s);
    }
  });
});
