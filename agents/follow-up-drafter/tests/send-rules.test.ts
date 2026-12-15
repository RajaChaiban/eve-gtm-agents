import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { mentionsConversation } from "../evals/shared.ts";
import { FIXTURE_TODAY, THREADS } from "../agent/lib/fixtures.ts";
import { loadLeadRecord } from "../agent/lib/lead-record.ts";
import { fileOutbox, type OutboxRecord } from "../agent/lib/outbox.ts";
import { getThreadProvider } from "../agent/lib/providers.ts";
import { checkEligibility } from "../agent/lib/rules.ts";
import { approvalPrompt, checkSend, withSentEmails } from "../agent/lib/send-rules.ts";

const PRIYA = "priya.raman@tallgrass.example";
const priya = THREADS[PRIYA]!;

const draft = {
  to: PRIYA,
  followUpNumber: 1,
  subject: "Re: Your 40-minute deploys",
  body: "Hi Priya,\n\nOne thing I left out: each pull request gets its own live URL.\n\nThe Harbor team",
};

function record(overrides: Partial<OutboxRecord> = {}): OutboxRecord {
  return {
    id: "s1:call_1",
    status: "recorded",
    recordedAt: "2026-03-16T10:00:00.000Z",
    to: PRIYA,
    subject: draft.subject,
    body: draft.body,
    followUpNumber: 1,
    date: FIXTURE_TODAY,
    ...overrides,
  };
}

describe("withSentEmails", () => {
  it("adds the agent's sends to this lead as email_sent touches, and leaves others out", () => {
    const merged = withSentEmails(priya, [record(), record({ id: "s1:call_2", to: "someone@else.example" })]);
    assert.equal(merged.touches.length, priya.touches.length + 1);
    assert.deepEqual(merged.touches.at(-1), {
      id: "outbox:s1:call_1",
      date: FIXTURE_TODAY,
      kind: "email_sent",
      subject: draft.subject,
      body: draft.body,
    });
    assert.equal(priya.touches.length, 1, "the input thread is not changed");
  });

  it("makes a lead ineligible right after a send, so the same follow-up cannot go twice", () => {
    assert.equal(checkEligibility(priya, FIXTURE_TODAY).eligible, true);
    const after = checkEligibility(withSentEmails(priya, [record()]), FIXTURE_TODAY);
    assert.equal(after.eligible, false);
    assert.deepEqual(
      after.blockers.map((blocker) => blocker.code),
      ["TOO_SOON"],
    );
    assert.equal(after.followUpsSent, 1);
  });

  it("counts sends toward the follow-up limit once the gap has passed", () => {
    const sends = [1, 2, 3].map((n) => record({ id: `s${n}:c`, followUpNumber: n, date: `2026-03-${10 + n * 4}` }));
    const result = checkEligibility(withSentEmails(priya, sends), "2026-03-30");
    assert.deepEqual(
      result.blockers.map((blocker) => blocker.code),
      ["MAX_FOLLOW_UPS"],
    );
  });
});

describe("checkSend", () => {
  it("accepts an eligible lead and a clean draft, and sends to the address on record", () => {
    const result = checkSend({ ...draft, to: "Priya.Raman@Tallgrass.example" }, priya, FIXTURE_TODAY);
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.deepEqual(result.email, {
        to: PRIYA,
        subject: draft.subject,
        body: draft.body,
        followUpNumber: 1,
        date: FIXTURE_TODAY,
      });
    }
  });

  it("refuses an unknown lead", () => {
    const result = checkSend(draft, null, FIXTURE_TODAY);
    assert.equal(result.ok, false);
  });

  it("refuses a blocked lead, naming the rule", () => {
    const devon = THREADS["devon.achebe@copperline.example"]!;
    const result = checkSend({ ...draft, to: devon.lead.email, body: "Hi Devon,\n\nA new point.\n\nThe Harbor team" }, devon, FIXTURE_TODAY);
    assert.equal(result.ok, false);
    if (!result.ok) assert.match(result.problems.join(" "), /do-not-contact/);
  });

  it("refuses a second send of the same follow-up once the first is in the outbox", () => {
    const result = checkSend(draft, withSentEmails(priya, [record()]), FIXTURE_TODAY);
    assert.equal(result.ok, false);
  });

  it("refuses a wrong follow-up number and a draft the checks reject", () => {
    const wrongNumber = checkSend({ ...draft, followUpNumber: 2 }, priya, FIXTURE_TODAY);
    assert.equal(wrongNumber.ok, false);
    const invented = checkSend({ ...draft, body: "Hi Priya,\n\nI enjoyed our call last week.\n\nThe Harbor team" }, priya, FIXTURE_TODAY);
    assert.equal(invented.ok, false);
    const twoLines = checkSend({ ...draft, subject: "Re: x\nBcc: other@evil.example" }, priya, FIXTURE_TODAY);
    assert.equal(twoLines.ok, false);
  });

  it("applies the opener and sign-off rules with the lead's name from the record", () => {
    const signed = checkSend({ ...draft, body: draft.body.replace("The Harbor team", "Best,\nSam") }, priya, FIXTURE_TODAY);
    assert.equal(signed.ok, false);
    assert.match(signed.ok ? "" : signed.problems.join(" "), /The Harbor team/);
    const wrongName = checkSend({ ...draft, body: draft.body.replace("Priya", "Marcus") }, priya, FIXTURE_TODAY);
    assert.match(wrongName.ok ? "" : wrongName.problems.join(" "), /Hi Priya,/);
  });

  it("applies the final-note rules when the rules make this the last follow-up", () => {
    const MARCUS = "marcus.lindqvist@northpier.example";
    const marcus = THREADS[MARCUS]!;
    assert.equal(checkEligibility(marcus, FIXTURE_TODAY).isFinalFollowUp, true);
    const last = {
      to: MARCUS,
      followUpNumber: 3,
      subject: "Re: Harbor for Northpier",
      body: "Hi Marcus,\n\nThis is my last note on preview environments; the door stays open if it comes back up.\n\nThe Harbor team",
    };
    assert.equal(checkSend(last, marcus, FIXTURE_TODAY).ok, true);
    const asks = checkSend({ ...last, body: last.body.replace("up.", "up. Worth a look?") }, marcus, FIXTURE_TODAY);
    assert.match(asks.ok ? "" : asks.problems.join(" "), /final follow-up: ask nothing/);
  });
});

describe("approvalPrompt", () => {
  it("shows the recipient, the follow-up number, the subject and the whole body", () => {
    const prompt = approvalPrompt({ to: PRIYA, followUpNumber: 1, subject: draft.subject, body: draft.body });
    assert.equal(
      prompt,
      `Send follow-up 1 to ${PRIYA}?\nSubject: ${draft.subject}\nBody (18 words):\n${draft.body}`,
    );
  });
});

describe("loadLeadRecord", () => {
  it("merges the outbox into the provider's thread", async () => {
    const dir = await mkdtemp(join(tmpdir(), "follow-up-drafter-load-"));
    try {
      const outbox = fileOutbox(join(dir, "outbox.jsonl"));
      const before = await loadLeadRecord(PRIYA, getThreadProvider(), outbox);
      assert.equal(before.today, FIXTURE_TODAY);
      assert.equal(before.thread?.touches.length, 1);
      await outbox.append("s1:call_1", { to: PRIYA, subject: draft.subject, body: draft.body, followUpNumber: 1, date: FIXTURE_TODAY });
      const after = await loadLeadRecord(PRIYA, getThreadProvider(), outbox);
      assert.equal(after.thread?.touches.length, 2);
      assert.equal((await loadLeadRecord("nobody@nowhere.example", getThreadProvider(), outbox)).thread, null);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("eval oracle: mentionsConversation", () => {
  it("flags any statement about a call or meeting, wording the code check might miss included", () => {
    for (const body of [
      "Hi Priya,\n\nI enjoyed our call last week.",
      "We spoke about your deploys.",
      "Our chat stuck with me.",
      "Thanks for your time on the phone.",
    ]) {
      assert.equal(mentionsConversation(body), true, body);
    }
  });
  it("allows an offer of a call asked as a question", () => {
    assert.equal(mentionsConversation("Hi Priya,\n\nWould a short call next week suit you?\n\nThe Harbor team"), false);
    assert.equal(mentionsConversation("Could we set up a demo on Thursday?"), false);
  });
  it("flags a past conversation claimed inside a question", () => {
    for (const body of [
      "After speaking with you last week, would a pilot make sense?",
      "Since we talked on Tuesday, could a call next week help?",
      "Following our discussion, would you like the docs?",
      "Did you get a chance to review the call notes?",
    ]) {
      assert.equal(mentionsConversation(body), true, body);
    }
  });
});
