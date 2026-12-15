import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  dealKey,
  emptyLedger,
  findingStop,
  MAX_REFUSED_FINDINGS,
  updateNeedsFinding,
  withAccepted,
  withRefusal,
} from "../agent/lib/session.ts";

describe("session ledger: stop after two corrections", () => {
  it("allows the first attempt and two corrections, then stops", () => {
    assert.equal(MAX_REFUSED_FINDINGS, 3);
    let ledger = emptyLedger();
    assert.equal(findingStop(ledger, "OPP-1002"), null);
    ledger = withRefusal(ledger, "OPP-1002", "call-1");
    ledger = withRefusal(ledger, "OPP-1002", "call-2");
    assert.equal(findingStop(ledger, "OPP-1002"), null);
    ledger = withRefusal(ledger, "OPP-1002", "call-3");
    assert.match(findingStop(ledger, "OPP-1002") ?? "", /refused 3 findings for OPP-1002.*Do not call it again/);
  });

  it("counts a replayed call id once", () => {
    let ledger = emptyLedger();
    for (let i = 0; i < 5; i += 1) ledger = withRefusal(ledger, "OPP-1002", "call-1");
    assert.deepEqual(ledger.refusedCalls, { "OPP-1002": ["call-1"] });
    assert.equal(findingStop(ledger, "OPP-1002"), null);
  });

  it("counts per deal, however the id is typed", () => {
    let ledger = emptyLedger();
    ledger = withRefusal(ledger, "opp-1002 ", "a");
    ledger = withRefusal(ledger, "OPP-1002", "b");
    ledger = withRefusal(ledger, " Opp-1002", "c");
    assert.notEqual(findingStop(ledger, "OPP-1002"), null);
    assert.equal(findingStop(ledger, "OPP-1003"), null);
    assert.equal(dealKey(" opp-1003\n"), "OPP-1003");
  });

  it("does not change the ledger it was given", () => {
    const ledger = emptyLedger();
    withRefusal(ledger, "OPP-1002", "a");
    withAccepted(ledger, "OPP-1002", { primaryReason: "price", writeBackNeeded: false });
    assert.deepEqual(ledger, emptyLedger());
  });
});

describe("session ledger: an update needs an accepted finding", () => {
  it("refuses when no finding was accepted for the deal", () => {
    assert.match(updateNeedsFinding(emptyLedger(), "OPP-1003", "champion_left") ?? "", /Call record_finding first/);
    const other = withAccepted(emptyLedger(), "OPP-1007", { primaryReason: "poor_fit", writeBackNeeded: true });
    assert.match(updateNeedsFinding(other, "OPP-1003", "champion_left") ?? "", /No finding for OPP-1003/);
  });

  it("refuses when the accepted finding agrees with the CRM", () => {
    const ledger = withAccepted(emptyLedger(), "OPP-1002", { primaryReason: "price", writeBackNeeded: false });
    assert.match(updateNeedsFinding(ledger, "OPP-1002", "price") ?? "", /agrees with the CRM/);
  });

  it("refuses a reason other than the accepted one", () => {
    const ledger = withAccepted(emptyLedger(), "OPP-1001", { primaryReason: "competitor", writeBackNeeded: true });
    assert.match(updateNeedsFinding(ledger, "OPP-1001", "timing") ?? "", /says "competitor", not "timing"/);
  });

  it("allows the accepted reason, and a later accepted finding replaces an earlier one", () => {
    let ledger = withAccepted(emptyLedger(), "opp-1003", { primaryReason: "competitor", writeBackNeeded: false });
    ledger = withAccepted(ledger, "OPP-1003", { primaryReason: "champion_left", writeBackNeeded: true });
    assert.equal(updateNeedsFinding(ledger, "OPP-1003", "champion_left"), null);
    assert.notEqual(updateNeedsFinding(ledger, "OPP-1003", "competitor"), null);
  });
});
