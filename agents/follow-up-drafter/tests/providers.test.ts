import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fixtureToday } from "../agent/lib/fixture-provider.ts";
import { FIXTURE_TODAY, THREADS } from "../agent/lib/fixtures.ts";
import { getThreadProvider } from "../agent/lib/providers.ts";
import { checkDraft, checkEligibility, parseDay } from "../agent/lib/rules.ts";

const provider = getThreadProvider();

describe("fixture provider", () => {
  it("finds a lead by email, ignoring case and outer spaces", async () => {
    const thread = await provider.getThread("  Priya.Raman@Tallgrass.example ");
    assert.equal(thread?.lead.name, "Priya Raman");
    assert.equal(thread?.touches.length, 1);
  });

  it("returns null, not an error, for unknown or malformed addresses", async () => {
    assert.equal(await provider.getThread("nobody@nowhere.example"), null);
    assert.equal(await provider.getThread("not an email"), null);
    assert.equal(await provider.getThread(""), null);
    // Inherited object keys are not leads.
    for (const key of ["constructor", "__proto__", "toString", "hasOwnProperty"]) {
      assert.equal(await provider.getThread(key), null, key);
    }
  });

  it("uses the fixed fixture date unless a valid override is given", () => {
    assert.equal(fixtureToday(undefined), FIXTURE_TODAY);
    assert.equal(fixtureToday("2026-04-01"), "2026-04-01");
    assert.equal(fixtureToday("tomorrow"), FIXTURE_TODAY);
    assert.notEqual(parseDay(provider.today()), null);
  });
});

describe("fixture data", () => {
  const threads = Object.entries(THREADS);

  it("has 8 to 15 leads, each keyed by its own lower-case address", () => {
    assert.ok(threads.length >= 8 && threads.length <= 15, String(threads.length));
    for (const [key, thread] of threads) {
      assert.equal(thread.lead.email, key);
      assert.equal(key, key.toLowerCase());
    }
  });

  it("uses only .example domains", () => {
    for (const [key] of threads) assert.match(key, /@[a-z0-9.-]+\.example$/);
    assert.equal(/@(?![a-z0-9.-]+\.example\b)/i.test(JSON.stringify(THREADS)), false);
  });

  it("gives every touch a unique id and a real date on or before the fixture date", () => {
    const ids = new Set<string>();
    const today = parseDay(FIXTURE_TODAY)!;
    // Ines Bakker's record is dated in the future on purpose (see fixtures.ts).
    for (const [email, thread] of threads) {
      if (email === "ines.bakker@tidewell.example") continue;
      for (const touch of thread.touches) {
        assert.equal(ids.has(touch.id), false, touch.id);
        ids.add(touch.id);
        const day = parseDay(touch.date);
        assert.notEqual(day, null, touch.id);
        assert.ok(day! <= today, touch.id);
      }
    }
  });

  it("gives every email a subject and a body", () => {
    for (const [, thread] of threads) {
      for (const touch of thread.touches) {
        if (touch.kind !== "email_sent" && touch.kind !== "email_received") continue;
        assert.ok(touch.subject?.trim(), touch.id);
        assert.ok(touch.body?.trim(), touch.id);
      }
    }
  });

  it("holds earlier Harbor emails that themselves pass the claim and length checks", () => {
    for (const [, thread] of threads) {
      for (const touch of thread.touches) {
        if (touch.kind !== "email_sent") continue;
        const others = thread.touches.filter((other) => other.id !== touch.id);
        const check = checkDraft({ subject: touch.subject ?? "", body: touch.body ?? "" }, others, {
          leadName: thread.lead.name,
          isFinalFollowUp: false,
        });
        assert.deepEqual(check.problems, [], touch.id);
      }
    }
  });

  it("stores at least one thread out of date order, so record order is exercised", () => {
    const unsorted = threads.filter(([, thread]) =>
      thread.touches.some((touch, index) => index > 0 && touch.date < thread.touches[index - 1]!.date),
    );
    assert.ok(unsorted.length >= 1);
  });

  it("does not mention a call in a lead record unless the thread holds one", () => {
    for (const [email, thread] of threads) {
      if (!/\b(phone|call)\b/i.test(thread.lead.doNotContactReason ?? "")) continue;
      assert.ok(thread.touches.some((touch) => touch.kind === "call_held"), email);
    }
  });

  it("gives the outcome each record's comment promises on the fixture date", () => {
    const expected: Record<string, number | string[]> = {
      "priya.raman@tallgrass.example": 1,
      "marcus.lindqvist@northpier.example": 3,
      "elena.petrova@quillstack.example": ["MAX_FOLLOW_UPS"],
      "devon.achebe@copperline.example": ["DO_NOT_CONTACT"],
      "sofia.marchetti@lanternworks.example": ["LEAD_REPLIED"],
      "hiro.tanaka@fernbank.example": ["TOO_SOON"],
      "amara.nwosu@gridfolio.example": 1,
      "oliver.brandt@saltmarsh.example": ["TOO_SOON"],
      "nadia.rahimi@birchline.example": ["NO_EARLIER_OUTREACH"],
      "tomas.keller@alderpoint.example": 2,
      "grace.oyelaran@pinecrestapps.example": ["DO_NOT_CONTACT", "LEAD_REPLIED"],
      "jun.park@wavelength.example": ["LEAD_REPLIED"],
      "lucia.ferreira@marlowbay.example": ["LEAD_REPLIED"],
      "ravi.menon@quaystone.example": ["LEAD_REPLIED"],
      "ines.bakker@tidewell.example": ["TOO_SOON"],
    };
    assert.deepEqual(Object.keys(THREADS).sort(), Object.keys(expected).sort());
    for (const [email, outcome] of Object.entries(expected)) {
      const result = checkEligibility(THREADS[email]!, FIXTURE_TODAY);
      if (typeof outcome === "number") {
        assert.equal(result.eligible, true, email);
        assert.equal(result.followUpNumber, outcome, email);
      } else {
        assert.equal(result.eligible, false, email);
        assert.deepEqual(
          result.blockers.map((blocker) => blocker.code),
          outcome,
          email,
        );
      }
    }
  });
});
