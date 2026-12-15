// Tests for the guardrails added for production use: logged calls and meetings,
// cut-off histories, the "glad to connect you" fix, what the model is shown, and
// the send steps (session limit, replay, CRM note).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createFixtureConnector, CrmError, type CrmConnector } from "@gtm/crm";
import { crmThreadProvider } from "../agent/lib/crm-provider.ts";
import { FIXTURE_TODAY, THREADS } from "../agent/lib/fixtures.ts";
import { fixtureProvider } from "../agent/lib/fixture-provider.ts";
import type { Outbox, OutboundEmail, OutboxRecord } from "../agent/lib/outbox.ts";
import { buildRecord } from "../agent/lib/outbox.ts";
import { presentLead, presentThread, redactContactDetails, truncate } from "../agent/lib/present.ts";
import type { ThreadProvider } from "../agent/lib/providers.ts";
import {
  checkEligibility,
  countFollowUpsSent,
  findUnsupportedClaims,
  LIMITS,
  mayBeLeadEngagement,
  sortTouches,
} from "../agent/lib/rules.ts";
import { checkBeforeApproval, recordApprovedSend } from "../agent/lib/send.ts";
import { sendsInSession } from "../agent/lib/send-rules.ts";
import type { Lead, LeadThread, Touch, TouchKind } from "../agent/lib/types.ts";

const TODAY = "2026-03-16";
const lead: Lead = { email: "kai.osei@brightfold.example", name: "Kai Osei", title: "CTO", company: "Brightfold", doNotContact: false };
let n = 0;
const touch = (kind: TouchKind, date: string, extra: Partial<Touch> = {}): Touch => ({ id: `g${++n}`, date, kind, ...extra });
const thread = (touches: Touch[], extra: Partial<LeadThread> = {}): LeadThread => ({ lead, touches, ...extra });

describe("logged calls and meetings (outcome unknown)", () => {
  it("may be an engagement, unlike a voicemail", () => {
    assert.equal(mayBeLeadEngagement("call_logged"), true);
    assert.equal(mayBeLeadEngagement("meeting_logged"), true);
    assert.equal(mayBeLeadEngagement("voicemail_left"), false);
    assert.equal(mayBeLeadEngagement("email_sent"), false);
  });

  it("blocks a follow-up until Harbor emails on a later day", () => {
    const blocked = checkEligibility(thread([touch("email_sent", "2026-03-01"), touch("call_logged", "2026-03-05")]), TODAY);
    assert.deepEqual(blocked.blockers.map((b) => b.code), ["LEAD_REPLIED"]);
    const answered = checkEligibility(
      thread([touch("email_sent", "2026-03-01"), touch("meeting_logged", "2026-03-05"), touch("email_sent", "2026-03-06")]),
      TODAY,
    );
    assert.equal(answered.eligible, true);
  });

  it("does not reset the follow-up count, since it may have been a voicemail or a no-show", () => {
    const touches = [
      touch("email_sent", "2026-02-01"),
      touch("email_sent", "2026-02-06"),
      touch("call_logged", "2026-02-08"),
      touch("email_sent", "2026-02-10"),
      touch("email_sent", "2026-02-15"),
    ];
    assert.equal(countFollowUpsSent(touches), 3);
    assert.deepEqual(checkEligibility(thread(touches), TODAY).blockers.map((b) => b.code), ["MAX_FOLLOW_UPS"]);
  });

  it("sorts after Harbor's email on the same day", () => {
    const call = touch("call_logged", "2026-03-05");
    const email = touch("email_sent", "2026-03-05");
    assert.deepEqual(sortTouches([call, email]).map((t) => t.kind), ["email_sent", "call_logged"]);
  });

  it("blocks a meeting booked for a future day as too soon", () => {
    const result = checkEligibility(
      thread([touch("email_sent", "2026-03-01"), touch("email_sent", "2026-03-08"), touch("meeting_logged", "2026-03-20")]),
      TODAY,
    );
    assert.equal(result.eligible, false);
  });

  it("supports only 'I tried calling', never a conversation or a voicemail", () => {
    const touches = [touch("email_sent", "2026-03-01"), touch("call_logged", "2026-03-05")];
    assert.deepEqual(findUnsupportedClaims("I tried calling you on Tuesday.", touches), []);
    for (const text of ["Thanks for the call on Tuesday.", "I left you a voicemail.", "As we discussed, exports work."]) {
      assert.equal(findUnsupportedClaims(text, touches).length, 1, text);
    }
    const meeting = [touch("email_sent", "2026-03-01"), touch("meeting_logged", "2026-03-05")];
    assert.equal(findUnsupportedClaims("Thanks for joining the demo.", meeting).length, 1);
  });
});

describe("cut-off history", () => {
  it("blocks when older entries may be missing and no reply is in view", () => {
    const result = checkEligibility(thread([touch("email_sent", "2026-03-01")], { incomplete: true }), TODAY);
    assert.deepEqual(result.blockers.map((b) => b.code), ["BAD_RECORD"]);
    assert.match(result.blockers[0]!.message, /older ones were not read/);
  });

  it("reads it when the lead's last definite engagement is in view", () => {
    const result = checkEligibility(
      thread([touch("email_received", "2026-02-20"), touch("email_sent", "2026-02-21"), touch("email_sent", "2026-03-01")], {
        incomplete: true,
      }),
      TODAY,
    );
    assert.equal(result.eligible, true);
    assert.equal(result.followUpNumber, 2);
  });
});

describe("claim check: introductions and offers are not claims", () => {
  const emailOnly = [touch("email_sent", "2026-03-01")];
  it("does not flag 'glad to connect you with' or a future 'glad to connect'", () => {
    for (const text of [
      "Glad to connect you with our platform lead, who ran the same migration.",
      "Happy to share more. Glad to connect your team with ours.",
      "Great to connect them to the docs team if useful.",
      "I'd be glad to connect next week if that helps.",
      "We would be glad to connect whenever suits you.",
    ]) {
      assert.deepEqual(findUnsupportedClaims(text, emailOnly), [], text);
    }
  });
  it("still flags a past connection", () => {
    for (const text of ["Great connecting last week.", "Glad to connect on Monday.", "Great connecting with you yesterday."]) {
      assert.equal(findUnsupportedClaims(text, emailOnly).length, 1, text);
    }
  });
});

describe("what the model is shown", () => {
  it("removes other people's email addresses and phone numbers, keeps the lead's address and dates", () => {
    const text = "Reach me at kai.osei@brightfold.example or my EA ana@brightfold.example, +1 (555) 010-2030. Due 2026-03-16.";
    assert.equal(
      redactContactDetails(text, "Kai.Osei@brightfold.example"),
      "Reach me at kai.osei@brightfold.example or my EA [email address removed], [phone number removed]. Due 2026-03-16.",
    );
  });

  it("cuts long text and says how much was cut", () => {
    const long = "word ".repeat(1000).trim();
    const cut = truncate(long, 100);
    assert.ok(cut.length < 160);
    assert.match(cut, /\[\.\.\. cut, \d+ more characters\]$/);
    assert.equal(truncate("short", 100), "short");
  });

  it("shows the thread oldest first, without ids, and the lead without the CRM id", () => {
    const shown = presentThread([touch("email_sent", "2026-03-05", { body: "b" }), touch("email_sent", "2026-03-01", { body: "a" })], lead.email);
    assert.deepEqual(shown, [
      { date: "2026-03-01", kind: "email_sent", body: "a" },
      { date: "2026-03-05", kind: "email_sent", body: "b" },
    ]);
    assert.equal("crmContactId" in presentLead({ ...lead, crmContactId: "c_1" }), false);
  });
});

// ---------------------------------------------------------------------------
// The send steps, with an in-memory outbox.
// ---------------------------------------------------------------------------

function memoryOutbox(initial: OutboxRecord[] = []): Outbox & { records: OutboxRecord[] } {
  const records = [...initial];
  return {
    records,
    async append(id: string, email: OutboundEmail) {
      const existing = records.find((r) => r.id === id);
      if (existing) return { outcome: "already_recorded" as const, record: existing };
      const record = buildRecord(id, email, new Date("2026-03-16T10:00:00Z"));
      records.push(record);
      return { outcome: "recorded" as const, record };
    },
    async read() {
      return [...records];
    },
  };
}

const PRIYA = "priya.raman@tallgrass.example";
const request = {
  to: PRIYA,
  followUpNumber: 1,
  subject: "Re: Your 40-minute deploys",
  body: "Hi Priya,\n\nOne thing I left out: each pull request gets its own live URL.\n\nThe Harbor team",
};

describe("checkBeforeApproval", () => {
  it("passes an eligible lead and a clean draft", async () => {
    const result = await checkBeforeApproval(request, "s1", fixtureProvider, memoryOutbox());
    assert.equal(result.ok, true);
  });

  it("refuses once the session has recorded the maximum number of sends", async () => {
    const full = Array.from({ length: LIMITS.maxSendsPerSession }, (_, i) =>
      buildRecord(`s1:c${i}`, { to: `x${i}@other.example`, subject: "s", body: "b", followUpNumber: 1, date: FIXTURE_TODAY }, new Date()),
    );
    assert.equal(sendsInSession(full, "s1"), LIMITS.maxSendsPerSession);
    const refused = await checkBeforeApproval(request, "s1", fixtureProvider, memoryOutbox(full));
    assert.equal(refused.ok, false);
    if (!refused.ok) assert.match(refused.problems[0]!, /limit is 10 per session/);
    assert.equal((await checkBeforeApproval(request, "s2", fixtureProvider, memoryOutbox(full))).ok, true);
  });

  it("refuses, without the raw error, when the record cannot be read", async () => {
    const down: ThreadProvider = {
      async getThread() {
        throw new CrmError("unavailable", "socket hang up at 10.0.0.1", { provider: "hubspot" });
      },
      today: () => TODAY,
    };
    const result = await checkBeforeApproval(request, "s1", down, memoryOutbox());
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.match(result.problems[0]!, /could not be read/);
      assert.equal(result.problems[0]!.includes("10.0.0.1"), false);
    }
  });
});

describe("recordApprovedSend", () => {
  it("records to the outbox and says no CRM is configured for the fixture provider", async () => {
    const outbox = memoryOutbox();
    const result = await recordApprovedSend(request, { sessionId: "s1", callId: "c1" }, fixtureProvider, outbox);
    assert.equal(result.sent, true);
    if (result.sent) {
      assert.equal(result.replay, false);
      assert.deepEqual(result.crmLog, { status: "not_configured" });
    }
    assert.equal(outbox.records.length, 1);
  });

  it("does not record or log twice when the same step is replayed", async () => {
    const outbox = memoryOutbox();
    const first = await recordApprovedSend(request, { sessionId: "s1", callId: "c1" }, fixtureProvider, outbox);
    const again = await recordApprovedSend(request, { sessionId: "s1", callId: "c1" }, fixtureProvider, outbox);
    assert.equal(again.sent, true);
    if (first.sent && again.sent) {
      assert.equal(again.replay, true);
      assert.equal(again.id, first.id);
      assert.deepEqual(again.crmLog, { status: "skipped_replay" });
    }
    assert.equal(outbox.records.length, 1);
  });

  it("refuses a second, different call for the same follow-up", async () => {
    const outbox = memoryOutbox();
    await recordApprovedSend(request, { sessionId: "s1", callId: "c1" }, fixtureProvider, outbox);
    const second = await recordApprovedSend(request, { sessionId: "s1", callId: "c2" }, fixtureProvider, outbox);
    assert.equal(second.sent, false);
    assert.equal(outbox.records.length, 1);
  });

  function crmWithPriya(): CrmConnector & { writes: unknown[] } {
    const priya = THREADS[PRIYA]!;
    const email = priya.touches[0]!;
    return createFixtureConnector({
      contacts: [
        { id: "c_9", firstName: "Priya", lastName: "Raman", email: PRIYA, title: "VP Engineering", phone: "", accountId: null, ownerId: null, leadStatus: null, doNotContact: false, createdAt: null, lastActivityAt: null },
      ],
      activities: {
        "contact:c_9": [
          { id: "e1", kind: "email", direction: "outbound", occurredAt: `${email.date}T09:00:00Z`, subject: email.subject ?? "", body: email.body ?? "", ownerId: null },
        ],
      },
    });
  }

  it("logs one CRM note after a new record, through the connector's createNote", async () => {
    const crm = crmWithPriya();
    const provider = crmThreadProvider(crm, { today: FIXTURE_TODAY });
    const outbox = memoryOutbox();
    const result = await recordApprovedSend(request, { sessionId: "s1", callId: "c1" }, provider, outbox);
    assert.equal(result.sent, true);
    if (result.sent) assert.deepEqual(result.crmLog, { status: "logged", noteId: "note_1" });
    assert.equal(crm.writes.length, 1);
    await recordApprovedSend(request, { sessionId: "s1", callId: "c1" }, provider, outbox);
    assert.equal(crm.writes.length, 1, "a replay writes no second note");
  });

  it("keeps the outbox record and reports a failed CRM note for a person to log", async () => {
    const crm = crmWithPriya();
    crm.createNote = async () => {
      throw new CrmError("unauthorized", "missing scope", { provider: "hubspot", status: 403 });
    };
    const outbox = memoryOutbox();
    const result = await recordApprovedSend(request, { sessionId: "s1", callId: "c1" }, crmThreadProvider(crm, { today: FIXTURE_TODAY }), outbox);
    assert.equal(result.sent, true);
    if (result.sent) {
      assert.equal(result.crmLog.status, "failed");
      if (result.crmLog.status === "failed") assert.equal(result.crmLog.error.code, "unauthorized");
    }
    assert.equal(outbox.records.length, 1);
  });

  it("refuses a do-not-contact flag set in the CRM while the call waited for approval", async () => {
    const crm = crmWithPriya();
    const provider = crmThreadProvider(crm, { today: FIXTURE_TODAY });
    assert.equal((await checkBeforeApproval(request, "s1", provider, memoryOutbox())).ok, true);
    await crm.setDoNotContact("c_9");
    const outbox = memoryOutbox();
    const result = await recordApprovedSend(request, { sessionId: "s1", callId: "c1" }, provider, outbox);
    assert.equal(result.sent, false);
    if (!result.sent) assert.match(result.problems.join(" "), /do-not-contact/);
    assert.equal(outbox.records.length, 0);
  });
});
