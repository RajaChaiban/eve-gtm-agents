import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createFixtureConnector, CrmError, type CrmActivity, type CrmContact, type FixtureData } from "@gtm/crm";
import {
  activityToTouch,
  contactToLead,
  crmThreadProvider,
  dayInZone,
  isValidTimeZone,
  UNKNOWN_EMAIL_DIRECTION,
} from "../agent/lib/crm-provider.ts";
import { fixtureProvider } from "../agent/lib/fixture-provider.ts";
import { getThreadProvider } from "../agent/lib/providers.ts";
import { checkDraft, checkEligibility, LIMITS } from "../agent/lib/rules.ts";
import { describeSourceFailure } from "../agent/lib/source-errors.ts";

const EMAIL = "kai.osei@brightfold.example";

function contact(overrides: Partial<CrmContact> = {}): CrmContact {
  return {
    id: "c_1",
    firstName: "Kai",
    lastName: "Osei",
    email: EMAIL,
    title: "CTO",
    phone: "+1 555 010 2030",
    accountId: "a_1",
    ownerId: "u_1",
    leadStatus: null,
    doNotContact: false,
    createdAt: "2026-01-01T00:00:00Z",
    lastActivityAt: null,
    ...overrides,
  };
}

function activity(overrides: Partial<CrmActivity>): CrmActivity {
  return {
    id: "act",
    kind: "email",
    direction: "outbound",
    occurredAt: "2026-03-10T15:00:00Z",
    subject: "Your build times",
    body: "Hi Kai,\n\nHarbor builds each change on its own.\n\nThe Harbor team",
    ownerId: "u_1",
    ...overrides,
  };
}

function seed(activities: CrmActivity[], contactOverrides: Partial<CrmContact> = {}): FixtureData {
  return {
    contacts: [contact(contactOverrides)],
    accounts: [{ id: "a_1", name: "Brightfold", domain: "brightfold.example", industry: "Software", employees: 300, ownerId: null, createdAt: null, lastActivityAt: null }],
    activities: { "contact:c_1": activities },
  };
}

const fixedNow = () => new Date("2026-03-16T12:00:00Z");

describe("dayInZone", () => {
  it("turns a timestamp into the calendar day of the zone", () => {
    assert.equal(dayInZone("2026-03-16T23:30:00Z", "UTC"), "2026-03-16");
    assert.equal(dayInZone("2026-03-16T23:30:00Z", "Europe/Berlin"), "2026-03-17");
    assert.equal(dayInZone("2026-03-16T03:00:00Z", "America/Los_Angeles"), "2026-03-15");
  });
  it("gives an empty day for a missing or unreadable timestamp", () => {
    assert.equal(dayInZone(null, "UTC"), "");
    assert.equal(dayInZone("yesterday", "UTC"), "");
  });
  it("knows real zones and rejects made-up ones", () => {
    assert.equal(isValidTimeZone("Europe/Berlin"), true);
    assert.equal(isValidTimeZone("Mars/Olympus"), false);
  });
});

describe("activityToTouch", () => {
  it("maps email direction to email_sent and email_received, with subject and body", () => {
    assert.deepEqual(activityToTouch(activity({ id: "e1" }), "UTC"), {
      id: "crm:e1",
      date: "2026-03-10",
      kind: "email_sent",
      subject: "Your build times",
      body: "Hi Kai,\n\nHarbor builds each change on its own.\n\nThe Harbor team",
    });
    assert.equal(activityToTouch(activity({ direction: "inbound" }), "UTC")?.kind, "email_received");
  });

  it("marks an email of unknown direction with a kind the rules refuse", () => {
    assert.equal(activityToTouch(activity({ direction: null }), "UTC")?.kind, UNKNOWN_EMAIL_DIRECTION);
  });

  it("maps every call to call_logged and every meeting to meeting_logged, with the text as notes", () => {
    for (const direction of ["inbound", "outbound", null] as const) {
      const call = activityToTouch(activity({ kind: "call", direction, subject: "Call", body: "No answer" }), "UTC");
      assert.equal(call?.kind, "call_logged");
      assert.equal(call?.notes, "Call\nNo answer");
      assert.equal(call?.body, undefined);
    }
    assert.equal(activityToTouch(activity({ kind: "meeting", subject: null, body: "" }), "UTC")?.kind, "meeting_logged");
  });

  it("drops notes and tasks, which are not touches with the lead", () => {
    assert.equal(activityToTouch(activity({ kind: "note" }), "UTC"), null);
    assert.equal(activityToTouch(activity({ kind: "task" }), "UTC"), null);
  });
});

describe("contactToLead", () => {
  it("keeps what the drafter needs and leaves the phone number and owner out", () => {
    const lead = contactToLead(contact({ email: " Kai.Osei@Brightfold.example " }), "Brightfold");
    assert.deepEqual(lead, {
      email: EMAIL,
      name: "Kai Osei",
      title: "CTO",
      company: "Brightfold",
      doNotContact: false,
      crmContactId: "c_1",
    });
    assert.equal(JSON.stringify(lead).includes("555"), false);
  });
});

describe("crmThreadProvider", () => {
  it("reads a contact and its emails, calls and meetings into a thread the rules can judge", async () => {
    const crm = createFixtureConnector(seed([activity({ id: "e1" })]));
    const provider = crmThreadProvider(crm, { now: fixedNow });
    const thread = await provider.getThread(EMAIL);
    assert.equal(thread?.lead.company, "Brightfold");
    assert.equal(thread?.touches.length, 1);
    assert.equal(thread?.incomplete, undefined);
    assert.equal(provider.today(), "2026-03-16");
    const result = checkEligibility(thread!, provider.today());
    assert.equal(result.eligible, true);
    assert.equal(result.followUpNumber, 1);
  });

  it("returns null for an unknown address", async () => {
    const provider = crmThreadProvider(createFixtureConnector(seed([])), { now: fixedNow });
    assert.equal(await provider.getThread("nobody@nowhere.example"), null);
  });

  it("blocks a contact the CRM flags do-not-contact", async () => {
    const provider = crmThreadProvider(createFixtureConnector(seed([activity({})], { doNotContact: true })), { now: fixedNow });
    const result = checkEligibility((await provider.getThread(EMAIL))!, provider.today());
    assert.deepEqual(result.blockers.map((b) => b.code), ["DO_NOT_CONTACT"]);
  });

  it("blocks an email whose direction the CRM did not give (it could be a reply)", async () => {
    const provider = crmThreadProvider(
      createFixtureConnector(seed([activity({ id: "e1" }), activity({ id: "e2", direction: null, occurredAt: "2026-03-11T09:00:00Z" })])),
      { now: fixedNow },
    );
    const result = checkEligibility((await provider.getThread(EMAIL))!, provider.today());
    assert.deepEqual(result.blockers.map((b) => b.code), ["BAD_RECORD"]);
    assert.match(result.blockers[0]!.message, /crm:e2/);
  });

  it("blocks after a logged call with no later email, and never lets a logged call support a conversation claim", async () => {
    const provider = crmThreadProvider(
      createFixtureConnector(
        seed([activity({ id: "e1" }), activity({ id: "k1", kind: "call", occurredAt: "2026-03-11T09:00:00Z", body: "" })]),
      ),
      { now: fixedNow },
    );
    const thread = (await provider.getThread(EMAIL))!;
    const result = checkEligibility(thread, provider.today());
    assert.deepEqual(result.blockers.map((b) => b.code), ["LEAD_REPLIED"]);
    assert.match(result.blockers[0]!.message, /does not say whether the lead took part/);
    const draft = checkDraft({ subject: "Re: x", body: "Hi Kai,\n\nThanks for the call last week.\n\nThe Harbor team" }, thread.touches, {
      leadName: thread.lead.name,
      isFinalFollowUp: false,
    });
    assert.deepEqual(draft.problems.map((p) => p.code), ["UNSUPPORTED_CLAIM"]);
  });

  it("marks the thread incomplete when the CRM returns a full page", async () => {
    const many = Array.from({ length: LIMITS.maxThreadEntries + 5 }, (_, i) =>
      activity({ id: `e${i}`, occurredAt: new Date(Date.UTC(2025, 0, 1) + i * 86_400_000).toISOString() }),
    );
    const provider = crmThreadProvider(createFixtureConnector(seed(many)), { now: fixedNow });
    const thread = (await provider.getThread(EMAIL))!;
    assert.equal(thread.touches.length, LIMITS.maxThreadEntries);
    assert.equal(thread.incomplete, true);
    assert.deepEqual(checkEligibility(thread, provider.today()).blockers.map((b) => b.code), ["BAD_RECORD"]);
  });

  it("still reads the thread when the company lookup fails", async () => {
    const crm = createFixtureConnector(seed([activity({})]));
    crm.getAccount = async () => {
      throw new CrmError("unavailable", "down", { provider: "fixture" });
    };
    const thread = await crmThreadProvider(crm, { now: fixedNow }).getThread(EMAIL);
    assert.equal(thread?.lead.company, "");
  });

  it("lets the read error through, for the tools to describe", async () => {
    const crm = createFixtureConnector(seed([]));
    crm.findContactByEmail = async () => {
      throw new CrmError("rate_limited", "429", { provider: "fixture", status: 429 });
    };
    await assert.rejects(crmThreadProvider(crm).getThread(EMAIL), (error) => describeSourceFailure(error).code === "rate_limited");
  });

  it("uses an injected clock, a fixed today, and the time zone for today", () => {
    const crm = createFixtureConnector();
    assert.equal(crmThreadProvider(crm, { now: () => new Date("2026-03-16T23:30:00Z"), timeZone: "Asia/Tokyo" }).today(), "2026-03-17");
    assert.equal(crmThreadProvider(crm, { now: fixedNow, today: "2026-04-01" }).today(), "2026-04-01");
    assert.equal(crmThreadProvider(crm, { now: fixedNow, today: "soon" }).today(), "2026-03-16");
  });

  it("logs an approved send as one note on the contact", async () => {
    const crm = createFixtureConnector(seed([activity({})]));
    const provider = crmThreadProvider(crm, { now: fixedNow });
    const lead = (await provider.getThread(EMAIL))!.lead;
    const result = await provider.logSentEmail!(lead, { outboxId: "s1:c1", followUpNumber: 1, subject: "Re: x", body: "Hi Kai", date: "2026-03-16" });
    assert.deepEqual(result, { noteId: "note_1" });
    assert.equal(crm.writes.length, 1);
    const write = crm.writes[0]!;
    assert.equal(write.type, "note");
    if (write.type === "note") {
      assert.deepEqual(write.target, { kind: "contact", id: "c_1" });
      assert.match(write.body, /outbox id s1:c1/);
      assert.match(write.body, /Hi Kai$/);
    }
    // Notes are not read back as touches, so the log does not count twice.
    assert.equal((await provider.getThread(EMAIL))!.touches.length, 1);
  });
});

describe("getThreadProvider", () => {
  it("uses the agent's fixtures when CRM_PROVIDER is unset, blank or fixture", () => {
    assert.equal(getThreadProvider({}), fixtureProvider);
    assert.equal(getThreadProvider({ CRM_PROVIDER: " " }), fixtureProvider);
    assert.equal(getThreadProvider({ CRM_PROVIDER: "Fixture" }), fixtureProvider);
  });

  it("reports a missing CRM setting as not_configured, naming the variable and never a value", async () => {
    const provider = getThreadProvider({ CRM_PROVIDER: "hubspot" });
    await assert.rejects(provider.getThread(EMAIL), (error) => {
      const failure = describeSourceFailure(error);
      return failure.code === "not_configured" && /HUBSPOT_ACCESS_TOKEN/.test(failure.message);
    });
  });

  it("refuses an unknown CRM and an unknown time zone", async () => {
    await assert.rejects(getThreadProvider({ CRM_PROVIDER: "pipedrive" }).getThread(EMAIL), (e) => describeSourceFailure(e).code === "not_configured");
    await assert.rejects(
      getThreadProvider({ CRM_PROVIDER: "hubspot", HUBSPOT_ACCESS_TOKEN: "pat-x", HARBOR_TIMEZONE: "Mars/Olympus" }).getThread(EMAIL),
      (e) => /HARBOR_TIMEZONE/.test(describeSourceFailure(e).message),
    );
  });

  it("maps a CRM that stays down to a retryable failure, without the token in the message", async () => {
    const secret = "pat-na1-secret-value";
    const provider = getThreadProvider(
      { CRM_PROVIDER: "hubspot", HUBSPOT_ACCESS_TOKEN: secret, CRM_MAX_RETRIES: "1" },
      {
        fetch: async () => {
          throw new TypeError("fetch failed");
        },
        sleep: async () => {},
        random: () => 0,
      },
    );
    await assert.rejects(provider.getThread(EMAIL), (error) => {
      const failure = describeSourceFailure(error);
      return failure.code === "unavailable" && failure.retryable && !JSON.stringify(failure).includes(secret);
    });
  });

  it("maps a 401 to a non-retryable failure", async () => {
    const provider = getThreadProvider(
      { CRM_PROVIDER: "hubspot", HUBSPOT_ACCESS_TOKEN: "pat-x" },
      { fetch: async () => new Response(JSON.stringify({ message: "expired" }), { status: 401 }), sleep: async () => {} },
    );
    await assert.rejects(provider.getThread(EMAIL), (error) => {
      const failure = describeSourceFailure(error);
      return failure.code === "unauthorized" && !failure.retryable;
    });
  });
});

describe("describeSourceFailure", () => {
  it("gives a fixed message per code and never the raw text of an unknown error", () => {
    for (const code of ["unavailable", "rate_limited", "unauthorized", "invalid", "not_found", "unsupported"] as const) {
      const failure = describeSourceFailure(new CrmError(code, "raw detail with Bearer abc123", { provider: "hubspot" }));
      assert.equal(failure.code, code);
      assert.equal(failure.message.includes("abc123"), false, code);
    }
    const unknown = describeSourceFailure(new Error("password=hunter2"));
    assert.equal(unknown.code, "unexpected");
    assert.equal(unknown.message.includes("hunter2"), false);
  });
});
