import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  allowedLabels,
  approvalPrompt,
  detectOptOut,
  emailDomain,
  extractReferralEmails,
  isAutoReply,
  nextStepFor,
  planChange,
  POLICY,
  readSignals,
  resumeDateFor,
  shouldSuppress,
  stripQuotedText,
  validateLabel,
} from "../agent/lib/rules.ts";
import type { ReplySignals } from "../agent/lib/rules.ts";
import { LABELS } from "../agent/lib/types.ts";
import type { Lead, Reply } from "../agent/lib/types.ts";

const QUOTE =
  "On Mon, 7 Dec 2026 at 09:12, Nina Brooks <nina.brooks@harbor.example> wrote:\n" +
  "> Worth a call?\n> To stop receiving these emails, reply with the word unsubscribe.";

function makeReply(body: string, extra: Partial<Reply> = {}): Reply {
  return {
    id: "rpl_test",
    from: "lead@acme.example",
    to: "nina.brooks@harbor.example",
    subject: "Re: Faster deploys",
    receivedAt: "2026-12-09T10:00:00Z", // a Wednesday
    headers: {},
    body,
    ...extra,
  };
}

const lead: Lead = {
  email: "lead@acme.example",
  name: "Lee Adams",
  company: "Acme Software",
  title: "CTO",
  ownerEmail: "nina.brooks@harbor.example",
  status: "in_sequence",
  sequenceState: "active",
  doNotContact: false,
  resumeOn: null,
};

const quiet: ReplySignals = { autoReply: false, optOutPhrase: null, statedResumeOn: null, referralEmails: [] };

describe("stripQuotedText", () => {
  it("drops everything from the quote header down", () => {
    assert.equal(stripQuotedText(`Yes, let us talk.\n\n${QUOTE}`), "Yes, let us talk.");
  });
  it("drops > lines and keeps text written between them", () => {
    assert.equal(stripQuotedText("> Worth a call?\nYes.\n> Thursday?\nFine."), "Yes.\nFine.");
  });
  it("keeps text written under a quote (bottom-posting)", () => {
    assert.equal(stripQuotedText(`${QUOTE}\n\nNo. Unsubscribe me.`), "No. Unsubscribe me.");
  });
  it("recognises an attribution wrapped over two lines, with an unprefixed quote below", () => {
    const wrapped =
      "Sounds good.\n\nOn Mon, 7 Dec 2026 at 09:12, Nina Brooks\n<nina.brooks@harbor.example> wrote:\n" +
      "Worth a call?\nTo stop receiving these emails, reply with the word unsubscribe.";
    assert.equal(stripQuotedText(wrapped), "Sounds good.");
  });
  it("stops at forwarded and original-message markers", () => {
    assert.equal(stripQuotedText("See below.\r\n-----Original Message-----\r\nunsubscribe"), "See below.");
    assert.equal(stripQuotedText("Mine.\nFrom: Nina Brooks\nSent: Monday\nunsubscribe"), "Mine.");
    assert.equal(stripQuotedText("Mine.\n________________________________\nold"), "Mine.");
  });
  it("leaves an unquoted body alone", () => {
    assert.equal(stripQuotedText("  Not for us.  "), "Not for us.");
    assert.equal(stripQuotedText(""), "");
  });
});

describe("detectOptOut", () => {
  it("finds explicit opt-out wording", () => {
    const cases: Record<string, string> = {
      "Unsubscribe.": "unsubscribe",
      "UNSUBSCRIBE ME": "unsubscribe",
      "Please remove me from your list": "remove me",
      "Remove me.": "remove me",
      "Please remove me from whatever list it came from.": "remove me",
      "remove my email from your database": "remove my email",
      "I unsubscribed last month and you still write": "unsubscribed",
      "Stop sending me these.": "stop sending",
      "I clicked your unsubscribe link twice and still get these.": "unsubscribe",
      "We've already unsubscribed.": "unsubscribed",
      "I want to unsubscribe": "unsubscribe",
      "Please unsubscribe from your list": "unsubscribe",
      "Stop emailing.": "stop emailing",
      "Please opt us out of your mailing list": "opt us out",
      "Take us off your list.": "take us off",
      "Please stop emailing me.": "stop emailing",
      "Stop  contacting my team": "stop contacting",
      "Do not contact me again": "do not contact me",
      "Don’t email us": "don't email us",
      "No more emails please": "no more emails",
      "I am opting out": "opting out",
      "opt me out": "opt me out",
    };
    for (const [text, phrase] of Object.entries(cases)) assert.equal(detectOptOut(text), phrase, text);
  });
  it("ignores opt-out wording that is only in the quoted email", () => {
    assert.equal(detectOptOut(`Sounds good, Thursday works.\n\n${QUOTE}`), null);
  });
  it("still finds it above a quote, and below one", () => {
    assert.equal(detectOptOut(`Unsubscribe.\n\n${QUOTE}`), "unsubscribe");
    assert.equal(detectOptOut(`${QUOTE}\n\nNo. Unsubscribe me.`), "unsubscribe");
  });
  it("does not fire on everyday words that only look like an opt-out", () => {
    for (const text of [
      "We would love to stop writing deploy scripts by hand. Can you do a call Thursday?",
      "We want to stop sending builds to staging manually. Send pricing?",
      "Please remove me from this thread and talk to dana@quillstack.example, she owns deploys.",
      "We let teams opt out of the shared pipeline today. Interested.",
      "Don't unsubscribe me, but the timing is bad.",
      "I do not want to unsubscribe, just ask again in spring.",
      "Thanks, Sam\nAcme Corp\nTo unsubscribe from Acme news click here.",
      "Our unsubscribe service is slow; can Harbor host it? Call Thursday?",
      "How do I unsubscribe from Vercel's newsletter? Anyway, let's talk.",
      "I want to unsubscribe from Vercel's newsletter, but your pitch is interesting.",
      "I want to stop emailing staging logs around - can Harbor help?",
      "We need to stop contacting customers by hand on every deploy.",
      "Sounds good.\n\nOn Mon, 7 Dec 2026 at 09:12, Nina Brooks\n<nina.brooks@harbor.example> wrote:\nTo stop receiving these emails, reply with the word unsubscribe.",
    ]) {
      assert.equal(detectOptOut(text), null, text);
    }
  });
  it("does not fire on a plain no or an indirect request", () => {
    for (const text of [
      "Not interested, thanks.",
      "Lose my address and do not make me say it twice.",
      "We stopped using that vendor.",
      "I asked you to leave me alone last year.",
      "Please do not make contact lists from our site.",
      "",
    ]) {
      assert.equal(detectOptOut(text), null, text);
    }
  });
});

describe("isAutoReply", () => {
  it("reads the standard headers in any case", () => {
    assert.equal(isAutoReply({ "Auto-Submitted": "auto-replied" }, "Re: hi"), true);
    assert.equal(isAutoReply({ "auto-submitted": "AUTO-GENERATED" }, "Re: hi"), true);
    assert.equal(isAutoReply({ "X-Autoreply": "yes" }, "Re: hi"), true);
    assert.equal(isAutoReply({ Precedence: "auto_reply" }, "Re: hi"), true);
  });
  it("treats Auto-Submitted: no and unrelated headers as a person", () => {
    assert.equal(isAutoReply({ "Auto-Submitted": "no" }, "Re: hi"), false);
    assert.equal(isAutoReply({ Precedence: "bulk", "X-Mailer": "x" }, "Re: hi"), false);
    assert.equal(isAutoReply({ "X-Autoreply": "no" }, "Re: hi"), false);
    assert.equal(isAutoReply({ "X-Autorespond": "False" }, "Re: hi"), false);
    assert.equal(isAutoReply({}, "Re: hi"), false);
  });
  it("falls back to the subject line", () => {
    assert.equal(isAutoReply({}, "Automatic reply: Faster deploys"), true);
    assert.equal(isAutoReply({}, "Out of Office"), true);
    assert.equal(isAutoReply({}, "OOO until Monday"), true);
    assert.equal(isAutoReply({}, "Re: are you out of office?"), false);
  });
});

describe("emailDomain", () => {
  it("returns the lower-cased domain or null", () => {
    assert.equal(emailDomain(" Lee@Acme.Example "), "acme.example");
    for (const bad of ["", "lee", "lee@", "@acme.example", "a b@c.example"]) assert.equal(emailDomain(bad), null, bad);
  });
});

describe("extractReferralEmails", () => {
  it("returns other people's addresses, in order, once each", () => {
    assert.deepEqual(
      extractReferralEmails(
        "Talk to Ines.Ferreira@acme.example or sam@acme.example. Again: sam@acme.example.",
        "lead@acme.example",
      ),
      ["ines.ferreira@acme.example", "sam@acme.example"],
    );
  });
  it("leaves out the sender, Harbor, and anything in the quote", () => {
    assert.deepEqual(
      extractReferralEmails(
        `I am lead@acme.example; cc nina.brooks@${POLICY.sellerDomain}.\n\n${QUOTE}\n> ask bo@acme.example`,
        "Lead@Acme.example",
      ),
      [],
    );
  });
  it("treats any subdomain of Harbor's domain as Harbor", () => {
    assert.deepEqual(extractReferralEmails(`Ask nina@mail.${POLICY.sellerDomain}.`, "lead@acme.example"), []);
  });
});

describe("readSignals", () => {
  it("collects every signal for a person's reply", () => {
    const signals = readSignals(makeReply("Please stop emailing me. Ask kim@acme.example, back on 5 January."));
    assert.deepEqual(signals, {
      autoReply: false,
      optOutPhrase: "stop emailing",
      statedResumeOn: "2027-01-05",
      referralEmails: ["kim@acme.example"],
    });
  });
  it("does not treat an auto-responder's footer as the person opting out", () => {
    const signals = readSignals(
      makeReply("I am away until 5 January. To unsubscribe from this list, click here.", {
        headers: { "Auto-Submitted": "auto-replied" },
      }),
    );
    assert.equal(signals.autoReply, true);
    assert.equal(signals.optOutPhrase, null);
    assert.equal(signals.statedResumeOn, "2027-01-05");
  });
  it("does not read a date out of the quoted email", () => {
    assert.equal(readSignals(makeReply("Not now.\n\n> I am back on 5 January")).statedResumeOn, null);
  });
  it("does not throw when the received time is not a date", () => {
    const signals = readSignals(makeReply("Unsubscribe. Back on 5 January.", { receivedAt: "" }));
    assert.equal(signals.optOutPhrase, "unsubscribe");
    assert.equal(signals.statedResumeOn, null);
  });
});

describe("allowedLabels and validateLabel", () => {
  it("allows every label when there is no hard signal", () => {
    assert.deepEqual(allowedLabels(quiet), [...LABELS]);
    for (const label of LABELS) assert.deepEqual(validateLabel(label, quiet), { ok: true });
  });
  it("allows only unsubscribe after explicit opt-out wording", () => {
    const signals = { ...quiet, optOutPhrase: "stop emailing" };
    assert.deepEqual(allowedLabels(signals), ["unsubscribe"]);
    const check = validateLabel("not_interested", signals);
    assert.ok(!check.ok);
    assert.ok(check.problem.includes("stop emailing"));
    assert.deepEqual(check.allowedLabels, ["unsubscribe"]);
  });
  it("refuses labels that need a person's words on an automatic reply", () => {
    const signals = { ...quiet, autoReply: true };
    assert.deepEqual(allowedLabels(signals), ["out_of_office", "wrong_person", "unsubscribe"]);
    for (const label of ["interested", "not_now", "not_interested"] as const) {
      const check = validateLabel(label, signals);
      assert.ok(!check.ok && check.problem.includes("automatic reply"), label);
    }
  });
  it("never refuses unsubscribe, whatever the signals", () => {
    for (const autoReply of [true, false]) {
      for (const optOutPhrase of [null, "unsubscribe"]) {
        const signals = { ...quiet, autoReply, optOutPhrase };
        assert.ok(allowedLabels(signals).includes("unsubscribe"));
        assert.deepEqual(validateLabel("unsubscribe", signals), { ok: true });
      }
    }
  });
});

describe("shouldSuppress", () => {
  it("is true for the unsubscribe label", () => {
    assert.equal(shouldSuppress("unsubscribe", quiet), true);
    const autoReply: ReplySignals = { ...quiet, autoReply: true };
    assert.equal(shouldSuppress("unsubscribe", autoReply), true);
  });
  it("is true for explicit wording even when the model chose another label", () => {
    for (const label of LABELS) {
      assert.equal(shouldSuppress(label, { ...quiet, optOutPhrase: "remove me" }), true, label);
    }
  });
  it("is false otherwise", () => {
    for (const label of LABELS.filter((l) => l !== "unsubscribe")) {
      assert.equal(shouldSuppress(label, quiet), false, label);
    }
  });
});

describe("resumeDateFor", () => {
  it("uses the stated date when there is one", () => {
    assert.deepEqual(resumeDateFor("out_of_office", "2027-01-05", "2026-12-09T10:00:00Z"), {
      resumeOn: "2027-01-05",
      source: "stated",
    });
  });
  it("falls back to the default wait, moved off a weekend", () => {
    // Wednesday + 7 days is a Wednesday.
    assert.deepEqual(resumeDateFor("out_of_office", null, "2026-12-09T10:00:00Z"), {
      resumeOn: "2026-12-16",
      source: "default",
    });
    // Saturday 5 December + 7 is Saturday the 12th, so Monday the 14th.
    assert.equal(resumeDateFor("out_of_office", null, "2026-12-05T10:00:00Z").resumeOn, "2026-12-14");
    // 9 December + 90 days is Tuesday 9 March 2027.
    assert.deepEqual(resumeDateFor("not_now", null, "2026-12-09T10:00:00Z"), {
      resumeOn: "2027-03-09",
      source: "default",
    });
  });
  it("caps a stated date at the policy maximum for the label", () => {
    // 9 December + 90 days is Tuesday 9 March 2027.
    assert.deepEqual(resumeDateFor("out_of_office", "2027-06-01", "2026-12-09T10:00:00Z"), {
      resumeOn: "2027-03-09",
      source: "capped",
    });
    // 9 December 2026 + 365 days is Thursday 9 December 2027.
    assert.deepEqual(resumeDateFor("not_now", "2029-09-03", "2026-12-09T10:00:00Z"), {
      resumeOn: "2027-12-09",
      source: "capped",
    });
    assert.equal(resumeDateFor("not_now", "2027-12-09", "2026-12-09T10:00:00Z").source, "stated");
  });
});

describe("planChange", () => {
  it("interested: engage, stop the sequence, and give the owner a task", () => {
    const change = planChange("interested", makeReply("Can we talk Thursday?"), lead);
    assert.deepEqual(change.set, { status: "engaged", sequenceState: "stopped", resumeOn: null });
    assert.equal(change.resumeSource, null);
    assert.deepEqual(change.tasks, ["nina.brooks@harbor.example: reply to Lee Adams personally by 2026-12-10."]);
  });
  it("interested on a Friday: the task is due Monday", () => {
    const change = planChange("interested", makeReply("Yes please.", { receivedAt: "2026-12-11T10:00:00Z" }), lead);
    assert.match(change.tasks[0]!, /by 2026-12-14\.$/);
  });
  it("not_now: nurture, pause, stated date", () => {
    const change = planChange("not_now", makeReply("Please check back on 15 February."), lead);
    assert.deepEqual(change.set, { status: "nurture", sequenceState: "paused", resumeOn: "2027-02-15" });
    assert.equal(change.resumeSource, "stated");
    assert.deepEqual(change.notes, []);
  });
  it("not_now with no date: default wait, and the approver is told", () => {
    const change = planChange("not_now", makeReply("Not a priority right now."), lead);
    assert.equal(change.set.resumeOn, "2027-03-09");
    assert.equal(change.resumeSource, "default");
    assert.equal(change.notes.length, 1);
  });
  it("not_interested: close, stop, and do not set do-not-contact", () => {
    const change = planChange("not_interested", makeReply("No fit."), lead);
    assert.deepEqual(change.set, { status: "closed_lost", sequenceState: "stopped", resumeOn: null });
    assert.equal("doNotContact" in change.set, false);
  });
  it("out_of_office: pause until the parsed date and leave the status alone", () => {
    const change = planChange("out_of_office", makeReply("Out from 20 December to 3 January."), lead);
    assert.deepEqual(change.set, { sequenceState: "paused", resumeOn: "2027-01-04" });
    assert.equal(change.resumeSource, "stated");
  });
  it("wrong_person: stop, and turn each referral into a task, never a new lead", () => {
    const withReferral = planChange("wrong_person", makeReply("Ines runs it now: ines@acme.example"), lead);
    assert.deepEqual(withReferral.set, { status: "wrong_contact", sequenceState: "stopped", resumeOn: null });
    assert.equal(withReferral.tasks.length, 1);
    assert.match(withReferral.tasks[0]!, /check ines@acme\.example before any outreach/);
    const without = planChange("wrong_person", makeReply("I left that team."), lead);
    assert.match(without.tasks[0]!, /find the right contact at Acme Software/);
  });
  it("unsubscribe: do-not-contact, stop, no resume date", () => {
    const change = planChange("unsubscribe", makeReply("Unsubscribe."), lead);
    assert.deepEqual(change.set, {
      status: "unsubscribed",
      sequenceState: "stopped",
      doNotContact: true,
      resumeOn: null,
    });
    assert.equal(change.notes.length, 1);
  });
  it("never clears do-not-contact, and never restarts a do-not-contact lead", () => {
    const blocked: Lead = { ...lead, doNotContact: true, status: "unsubscribed", sequenceState: "stopped" };
    for (const label of LABELS) {
      const change = planChange(label, makeReply("Back on 5 January. Call me."), blocked);
      assert.notEqual((change.set as { doNotContact?: boolean }).doNotContact, false, label);
      assert.equal(change.set.sequenceState, "stopped", label);
      assert.equal(change.set.resumeOn, null, label);
      assert.equal(change.resumeSource, null, label);
    }
    assert.match(planChange("interested", makeReply("Call me."), blocked).notes[0]!, /do-not-contact/);
  });
  it("leaves a do-not-contact lead's status alone for every label but unsubscribe", () => {
    const blocked: Lead = { ...lead, doNotContact: true, status: "unsubscribed", sequenceState: "stopped" };
    for (const label of LABELS.filter((l) => l !== "unsubscribe")) {
      assert.equal("status" in planChange(label, makeReply("Call me."), blocked).set, false, label);
    }
    assert.equal(planChange("unsubscribe", makeReply("Stop."), blocked).set.status, "unsubscribed");
  });
  it("tells the approver when a stated date was capped", () => {
    const change = planChange("not_now", makeReply("Reach out in 3 years."), lead);
    assert.equal(change.resumeSource, "capped");
    assert.equal(change.set.resumeOn, "2027-12-09");
    assert.match(change.notes[0]!, /365 days/);
  });
  it("does not need a valid received time to plan an unsubscribe", () => {
    const change = planChange("unsubscribe", makeReply("Unsubscribe.", { receivedAt: "" }), lead);
    assert.equal(change.set.doNotContact, true);
  });
  it("copies the label and the lead's address into the change", () => {
    const change = planChange("not_interested", makeReply("No."), lead);
    assert.equal(change.leadEmail, "lead@acme.example");
    assert.equal(change.label, "not_interested");
  });
});

describe("nextStepFor", () => {
  it("sends every label with a lead to the approval-gated tool", () => {
    for (const label of LABELS) assert.match(nextStepFor(label, true), /apply_lead_update/, label);
  });
  it("tells the model an unsubscribe has already taken effect", () => {
    assert.match(nextStepFor("unsubscribe", true), /did not wait for approval/);
    assert.match(nextStepFor("unsubscribe", false), /on the do-not-contact list/);
  });
  it("stops when there is no lead record", () => {
    assert.match(nextStepFor("interested", false), /Do not call apply_lead_update/);
  });
});

describe("approvalPrompt", () => {
  it("names the reply, the label and what the label changes", () => {
    assert.match(approvalPrompt("rpl_002", "not_now"), /"not_now".*rpl_002.*status nurture, sequence paused/s);
    assert.match(approvalPrompt("rpl_010", "unsubscribe"), /do-not-contact/);
    for (const label of LABELS) assert.ok(approvalPrompt("rpl_x", label).length > 60, label);
  });
});

describe("detectOptOut: past unsubscribes from other senders", () => {
  it("ignores an unsubscribe from someone else's mail", () => {
    assert.equal(detectOptOut("I unsubscribed from Datadog last year, love your stuff though"), null);
    assert.equal(detectOptOut("We've unsubscribed from most vendor newsletters."), null);
  });
  it("still honours an unsubscribe from this sender", () => {
    assert.equal(detectOptOut("I unsubscribed from your list last week, why am I still getting these?"), "unsubscribed");
    assert.equal(detectOptOut("I already unsubscribed."), "unsubscribed");
  });
});
