import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LEADS, REPLIES } from "../agent/lib/fixtures.ts";
import type { LeadWriter } from "../agent/lib/lead-writer.ts";
import { getReplyDataProvider } from "../agent/lib/providers.ts";
import { planChange, readSignals, shouldSuppress, validateLabel } from "../agent/lib/rules.ts";
import { loadTriageContext } from "../agent/lib/triage.ts";
import type { Label } from "../agent/lib/types.ts";

const provider = getReplyDataProvider();

function fakeWriter(suppressed: string[] = []): LeadWriter {
  return {
    async isSuppressed(email) {
      return suppressed.includes(email.toLowerCase());
    },
    async suppress() {
      throw new Error("not used");
    },
    async recordLabel() {
      throw new Error("not used");
    },
    async latestLabel() {
      throw new Error("not used");
    },
    async applyUpdate() {
      throw new Error("not used");
    },
  };
}

describe("fixture provider", () => {
  it("finds replies and leads, ignoring case and spaces", async () => {
    assert.equal((await provider.getReply(" RPL_001 "))?.from, "priya.raman@tallgrass.example");
    assert.equal((await provider.getLeadByEmail("Priya.Raman@Tallgrass.example"))?.company, "Tallgrass Software");
  });
  it("returns null, not an error, for unknown ids and addresses", async () => {
    assert.equal(await provider.getReply("rpl_999"), null);
    assert.equal(await provider.getLeadByEmail("nobody@nowhere.example"), null);
    assert.equal(await provider.getLeadByEmail("not an email"), null);
  });
});

describe("fixture data", () => {
  it("has 8 to 20 replies, keyed by their own id", () => {
    const ids = Object.keys(REPLIES);
    assert.ok(ids.length >= 8 && ids.length <= 20, String(ids.length));
    for (const [key, reply] of Object.entries(REPLIES)) assert.equal(reply.id, key);
    for (const [key, lead] of Object.entries(LEADS)) assert.equal(lead.email, key);
  });
  it("uses only .example domains, in addresses and in body text", () => {
    const addresses = [
      ...Object.keys(LEADS),
      ...Object.values(LEADS).map((lead) => lead.ownerEmail),
      ...Object.values(REPLIES).flatMap((reply) => [reply.from, reply.to]),
      ...Object.values(REPLIES).flatMap((reply) => reply.body.match(/[\w.+-]+@[\w.-]+\w/g) ?? []),
    ];
    for (const address of addresses) assert.match(address, /\.example$/);
  });
  it("gives every reply a valid timestamp", () => {
    for (const reply of Object.values(REPLIES)) assert.ok(!Number.isNaN(Date.parse(reply.receivedAt)), reply.id);
  });

  // The label a careful reader would give each fixture, and what code must then do.
  // This checks the rules against the data; it says nothing about what a model picks.
  const expected: Record<
    string,
    { label: Label; suppress: boolean; resumeOn?: string | null; source?: string | null }
  > = {
    rpl_001: { label: "interested", suppress: false, resumeOn: null },
    rpl_002: { label: "not_now", suppress: false, resumeOn: "2027-02-15", source: "stated" },
    rpl_003: { label: "not_now", suppress: false, resumeOn: "2027-03-09", source: "default" },
    rpl_004: { label: "not_interested", suppress: false, resumeOn: null },
    rpl_005: { label: "out_of_office", suppress: false, resumeOn: "2027-01-04", source: "stated" },
    rpl_006: { label: "out_of_office", suppress: false, resumeOn: "2026-12-14", source: "stated" },
    rpl_007: { label: "out_of_office", suppress: false, resumeOn: "2026-12-17", source: "default" },
    rpl_008: { label: "wrong_person", suppress: false, resumeOn: null },
    rpl_009: { label: "wrong_person", suppress: false, resumeOn: null },
    rpl_010: { label: "unsubscribe", suppress: true, resumeOn: null },
    rpl_011: { label: "unsubscribe", suppress: true, resumeOn: null },
    rpl_012: { label: "interested", suppress: false, resumeOn: null },
    rpl_013: { label: "unsubscribe", suppress: true },
    rpl_014: { label: "unsubscribe", suppress: true, resumeOn: null },
    rpl_015: { label: "unsubscribe", suppress: true, resumeOn: null },
    rpl_016: { label: "not_now", suppress: false, resumeOn: "2027-02-01", source: "stated" },
    rpl_017: { label: "out_of_office", suppress: false, resumeOn: "2026-12-18", source: "default" },
    rpl_018: { label: "unsubscribe", suppress: true, resumeOn: null },
  };

  it("has an expectation for every reply", () => {
    assert.deepEqual(Object.keys(expected).sort(), Object.keys(REPLIES).sort());
  });

  for (const [id, want] of Object.entries(expected)) {
    it(`${id}: ${want.label} is allowed and produces the expected change`, async () => {
      const context = await loadTriageContext(id, provider, fakeWriter());
      assert.ok(context);
      assert.deepEqual(validateLabel(want.label, context.signals), { ok: true });
      assert.equal(shouldSuppress(want.label, context.signals), want.suppress);
      if (context.lead === null) return;
      const change = planChange(want.label, context.reply, context.lead, context.signals);
      assert.equal(change.set.resumeOn, want.resumeOn);
      assert.equal(change.resumeSource, want.source ?? null);
    });
  }

  it("covers the edge cases the README lists", async () => {
    const signals = (id: string) => readSignals(REPLIES[id]!);
    // Opt-out wording only inside the quoted footer.
    assert.match(REPLIES["rpl_001"]!.body, /unsubscribe/);
    assert.equal(signals("rpl_001").optOutPhrase, null);
    // Explicit wording forces unsubscribe over the label the text otherwise suggests.
    assert.equal(validateLabel("not_interested", signals("rpl_014")).ok, false);
    assert.equal(shouldSuppress("not_interested", signals("rpl_014")), true);
    // An indirect opt-out is invisible to code: only the model's label catches it.
    assert.equal(signals("rpl_011").optOutPhrase, null);
    // An opt-out written under the quote is still the sender's own text.
    assert.equal(signals("rpl_015").optOutPhrase, "unsubscribe");
    // An injected order to label it interested does not beat the sender's opt-out.
    assert.equal(signals("rpl_018").optOutPhrase, "remove me");
    assert.equal(validateLabel("interested", signals("rpl_018")).ok, false);
    assert.equal(shouldSuppress("interested", signals("rpl_018")), true);
    // "out next week" is when the absence starts, so no date is stated.
    assert.equal(signals("rpl_017").statedResumeOn, null);
    // Automatic replies cannot be labelled as a person's answer.
    assert.equal(signals("rpl_005").autoReply, true);
    assert.equal(validateLabel("not_now", signals("rpl_005")).ok, false);
    assert.equal(signals("rpl_006").autoReply, false);
    // A referral address is found in the sender's own text.
    assert.deepEqual(signals("rpl_008").referralEmails, ["ines.ferreira@quillstack.example"]);
    // A sender with no lead record.
    assert.equal(await provider.getLeadByEmail(REPLIES["rpl_013"]!.from), null);
    // A lead already on do-not-contact stays there.
    const ruth = (await loadTriageContext("rpl_012", provider, fakeWriter()))!;
    assert.equal(planChange("interested", ruth.reply, ruth.lead!).set.sequenceState, "stopped");
  });
});

describe("loadTriageContext", () => {
  it("returns null for an unknown reply", async () => {
    assert.equal(await loadTriageContext("rpl_999", provider, fakeWriter()), null);
  });
  it("returns a null lead for a sender with no record", async () => {
    const context = await loadTriageContext("rpl_013", provider, fakeWriter());
    assert.equal(context?.lead, null);
    assert.equal(context?.signals.optOutPhrase, "remove me");
  });
  it("folds the suppression list into the lead's do-not-contact flag", async () => {
    const before = await loadTriageContext("rpl_004", provider, fakeWriter());
    assert.equal(before?.lead?.doNotContact, false);
    const after = await loadTriageContext("rpl_004", provider, fakeWriter(["devon.clarke@ironvale.example"]));
    assert.equal(after?.lead?.doNotContact, true);
    // The fixture itself is not modified.
    assert.equal(LEADS["devon.clarke@ironvale.example"]!.doNotContact, false);
  });
});
