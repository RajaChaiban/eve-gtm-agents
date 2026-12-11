import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fixtureProvider } from "../agent/lib/fixture-provider.ts";
import { CHAMPIONS, COMPANY_PROFILES, CRM_ACCOUNTS, DOMAIN_ALIASES, EMPLOYMENT } from "../agent/lib/fixtures.ts";
import { getChampionDataProvider } from "../agent/lib/providers.ts";
import { buildReviewItem } from "../agent/lib/store.ts";
import { findChange, runCheck } from "../agent/lib/watch.ts";

describe("fixtures", () => {
  it("has 20 champions with unique ids", () => {
    assert.equal(CHAMPIONS.length, 20);
    assert.equal(new Set(CHAMPIONS.map((champion) => champion.id)).size, CHAMPIONS.length);
  });
  it("uses only .example domains and addresses", () => {
    const domains = [
      ...CHAMPIONS.flatMap((c) => [c.company.domain, c.accountOwner.email.split("@")[1]]),
      ...Object.values(EMPLOYMENT).flatMap((e) => [e.company?.domain, e.workEmail?.split("@")[1]]),
      ...Object.keys(COMPANY_PROFILES),
      ...Object.values(CRM_ACCOUNTS).flatMap((a) => [a.domain, a.owner.email.split("@")[1]]),
      ...Object.entries(DOMAIN_ALIASES).flat(),
    ].filter((domain): domain is string => typeof domain === "string");
    assert.ok(domains.length > 40);
    for (const domain of domains) assert.match(domain, /\.example$/, domain);
  });
  it("keys every record by its own id or domain", () => {
    for (const [id, employment] of Object.entries(EMPLOYMENT)) assert.equal(employment.personId, id);
    for (const [domain, profile] of Object.entries(COMPANY_PROFILES)) assert.equal(profile.domain, domain);
    for (const [domain, crm] of Object.entries(CRM_ACCOUNTS)) assert.equal(crm.domain, domain);
  });
});

describe("fixture provider", () => {
  it("is what getChampionDataProvider returns", () => {
    assert.equal(getChampionDataProvider(), fixtureProvider);
  });
  it("returns null for unknown people and companies", async () => {
    assert.equal(await fixtureProvider.currentEmployment("ch_013"), null);
    assert.equal(await fixtureProvider.currentEmployment("nobody"), null);
    assert.equal(await fixtureProvider.companyProfile("driftwoodlabs.example"), null);
    assert.equal(await fixtureProvider.crmAccount("fernhill.example"), null);
  });
  it("resolves a rebranded domain to the current record", async () => {
    const crm = await fixtureProvider.crmAccount("https://www.slatepoint.example/");
    assert.equal(crm?.domain, "slateandpoint.example");
  });
});

describe("runCheck over the fixtures", () => {
  it("classifies every champion", async () => {
    const result = await runCheck(fixtureProvider, { mode: "interactive" });
    assert.equal(result.problem, null);
    assert.equal(result.championsChecked, 20);
    assert.equal(result.unchangedCount, 3); // ch_007 title variant, ch_008 rebrand, ch_009 no change
    assert.deepEqual(Object.fromEntries(result.changes.map((change) => [change.championId, change.kind])), {
      ch_001: "MOVED",
      ch_002: "MOVED",
      ch_003: "MOVED",
      ch_004: "MOVED",
      ch_005: "LEFT_UNKNOWN",
      ch_006: "PROMOTED",
      ch_010: "MOVED",
      ch_011: "MOVED",
      ch_014: "MOVED",
      ch_015: "MOVED",
      ch_016: "MOVED",
      ch_017: "MOVED",
      ch_018: "MOVED",
      ch_020: "MOVED",
    });
    assert.deepEqual(
      result.skipped.map((entry) => [entry.championId, entry.reason]),
      [
        ["ch_012", "TITLE_CHANGED"],
        ["ch_013", "NOT_FOUND"],
        ["ch_019", "STALE_SOURCE"],
      ],
    );
    assert.ok(result.changes.every((change) => change.queuedDraft === null));
  });

  it("allows OUTREACH only where every rule passes", async () => {
    const result = await runCheck(fixtureProvider, { mode: "interactive" });
    const outreach = result.changes.filter((change) => change.allowedActions.includes("OUTREACH"));
    assert.deepEqual(
      outreach.map((change) => change.championId),
      ["ch_001", "ch_015", "ch_016"],
    );
  });

  it("explains each blocked move", async () => {
    const result = await runCheck(fixtureProvider, { mode: "interactive" });
    const by = (id: string) => result.changes.find((change) => change.championId === id)!;
    const recipients = (id: string) => by(id).alertRecipients.map((owner) => owner.name);
    assert.equal(by("ch_002").newCompany?.icp.status, "DOES_NOT_FIT"); // 14,000 employees
    assert.equal(by("ch_003").newCompany?.account.status, "CUSTOMER");
    assert.deepEqual(recipients("ch_003"), ["Amara Diallo", "Devon Clarke"]);
    assert.equal(by("ch_004").newCompany?.account.status, "OPEN_OPPORTUNITY");
    assert.equal(by("ch_004").newCompany?.account.opportunityStage, "Evaluation");
    assert.deepEqual(recipients("ch_004"), ["Lena Fischer"]); // owns both accounts, listed once
    assert.equal(by("ch_010").newCompany?.icp.status, "UNKNOWN"); // no profile
    assert.equal(by("ch_011").newCompany?.icp.status, "DOES_NOT_FIT"); // six-person agency
    assert.equal(by("ch_014").newCompany?.icp.status, "FITS");
    assert.match(by("ch_014").outreachBlockers.join(" "), /No work email/);
    assert.equal(by("ch_016").newCompany?.icp.status, "FITS"); // exactly 2,000 employees
    assert.equal(by("ch_017").newCompany?.icp.status, "UNKNOWN"); // profile without a headcount
    assert.match(by("ch_017").newCompany?.icp.reasons.join(" ") ?? "", /Employee count is unknown/);
    assert.deepEqual(by("ch_018").newCompany?.icp.reasons, ["It is not a B2B software company."]);
    assert.deepEqual(by("ch_020").outreachBlockers.length, 1);
    assert.match(by("ch_020").outreachBlockers[0]!, /harrowgate\.example, not at Marlowe Insights/);
  });

  it("checks one champion when asked, ignoring case and spaces", async () => {
    const result = await runCheck(fixtureProvider, { mode: "interactive", championId: " CH_006 " });
    assert.equal(result.championsChecked, 1);
    assert.deepEqual(
      result.changes.map((change) => change.kind),
      ["PROMOTED"],
    );
  });

  it("reports an unknown champion id as a problem", async () => {
    const result = await runCheck(fixtureProvider, { mode: "interactive", championId: "ch_999" });
    assert.match(result.problem ?? "", /ch_999/);
    assert.equal(result.championsChecked, 0);
    assert.deepEqual(result.changes, []);
  });

  it("skips a change that was already alerted", async () => {
    const first = await runCheck(fixtureProvider, { mode: "interactive", championId: "ch_001" });
    const key = first.changes[0]!.changeKey;
    const second = await runCheck(fixtureProvider, {
      mode: "interactive",
      championId: "ch_001",
      handled: { alertedKeys: new Set([key]), queued: new Map() },
    });
    assert.deepEqual(second.changes, []);
    assert.deepEqual(
      second.skipped.map((entry) => entry.reason),
      ["ALREADY_ALERTED"],
    );
  });

  it("hands a queued draft to an interactive run and skips it in a scheduled run", async () => {
    const first = await runCheck(fixtureProvider, { mode: "scheduled", championId: "ch_005" });
    const change = first.changes[0]!;
    const item = buildReviewItem(
      {
        id: change.changeKey,
        championId: "ch_005",
        changeKey: change.changeKey,
        facts: "f",
        alertText: "Hannah left.",
        email: null,
      },
      new Date("2026-12-09T07:00:00.000Z"),
    );
    const handled = { alertedKeys: new Set<string>(), queued: new Map([[change.changeKey, item]]) };

    const scheduled = await runCheck(fixtureProvider, { mode: "scheduled", championId: "ch_005", handled });
    assert.deepEqual(scheduled.changes, []);
    assert.deepEqual(
      scheduled.skipped.map((entry) => entry.reason),
      ["ALREADY_QUEUED"],
    );

    const interactive = await runCheck(fixtureProvider, { mode: "interactive", championId: "ch_005", handled });
    assert.deepEqual(interactive.changes[0]!.queuedDraft, {
      alertText: "Hannah left.",
      email: null,
      queuedAt: "2026-12-09T07:00:00.000Z",
    });
  });
});

describe("findChange", () => {
  it("returns the report for a reportable change", async () => {
    const found = await findChange(fixtureProvider, "ch_001");
    assert.equal(found.ok, true);
    assert.equal(found.ok && found.report.current.workEmail, "dana.whitlock@fernhill.example");
  });
  it("refuses unknown ids and champions with nothing to report", async () => {
    const cases = [
      ["ch_999", /No champion/],
      ["ch_009", /UNCHANGED/],
      ["ch_012", /TITLE_CHANGED/],
      ["ch_013", /NOT_FOUND/],
      ["ch_019", /STALE_SOURCE/],
    ] as const;
    for (const [id, pattern] of cases) {
      const found = await findChange(fixtureProvider, id);
      assert.equal(found.ok, false, id);
      assert.match(found.ok ? "" : found.problem, pattern);
    }
  });
});
