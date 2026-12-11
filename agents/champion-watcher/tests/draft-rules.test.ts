import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DRAFT_LIMITS,
  checkAlertText,
  checkEmailDraft,
  checkOutreachEmail,
  countWords,
} from "../agent/lib/draft-rules.ts";
import { buildChangeReport } from "../agent/lib/rules.ts";
import type { Champion, CompanyProfile, Employment } from "../agent/lib/types.ts";

const words = (n: number) => Array.from({ length: n }, () => "word").join(" ");

const champion: Champion = {
  id: "c1",
  name: "Dana Whitlock",
  company: { name: "Old Co", domain: "old.example" },
  title: "Engineering Manager",
  lastCheckedAt: "2026-11-02",
  accountOwner: { name: "Lena Fischer", email: "lena.fischer@harbor.example" },
  relationshipNotes: "Led the rollout.",
};
const employment: Employment = {
  personId: "c1",
  company: { name: "New Co", domain: "new.example" },
  title: "VP Engineering",
  workEmail: "dana.whitlock@new.example",
  observedAt: "2026-12-08",
};
const fits: CompanyProfile = {
  name: "New Co",
  domain: "new.example",
  employees: 340,
  businessModel: "B2B",
  sellsSoftware: true,
  hasWebProduct: true,
  description: "Scheduling software.",
};
const open = buildChangeReport(champion, employment, "MOVED", { profile: fits, account: null });
const blocked = buildChangeReport(champion, employment, "MOVED", { profile: null, account: null });
const good = { to: "dana.whitlock@new.example", subject: "Congratulations on the new role", body: "Hi Dana, well done." };

describe("countWords", () => {
  it("counts words separated by any whitespace", () => {
    assert.equal(countWords("  one two\nthree\tfour "), 4);
    assert.equal(countWords("   "), 0);
  });
});

describe("checkAlertText", () => {
  it("accepts an alert at the limit and refuses one over it", () => {
    assert.deepEqual(checkAlertText(words(DRAFT_LIMITS.maxAlertWords)), []);
    assert.match(checkAlertText(words(DRAFT_LIMITS.maxAlertWords + 1)).join(" "), /91 words; the limit is 90/);
  });
  it("refuses an empty alert", () => {
    assert.match(checkAlertText("   ").join(" "), /empty/);
  });
});

describe("checkEmailDraft", () => {
  it("accepts a short personal email", () => {
    assert.deepEqual(checkEmailDraft(good.subject, good.body), []);
    assert.deepEqual(checkEmailDraft(words(7), words(110)), []);
  });
  it("refuses a long subject or body", () => {
    assert.match(checkEmailDraft(words(8), "Hi").join(" "), /subject has 8 words; the limit is 7/);
    assert.match(checkEmailDraft("Hi", words(111)).join(" "), /body has 111 words; the limit is 110/);
  });
  it("refuses a reply or forward prefix", () => {
    for (const subject of ["Re: catching up", "FWD: news", "fw: hello"]) {
      assert.match(checkEmailDraft(subject, "Hi").join(" "), /Re:/, subject);
    }
  });
  it("refuses prices, discounts and percentages", () => {
    for (const body of ["It costs $400 a month.", "We can do 20% off.", "A special discount for you.", "Only 99 EUR."]) {
      assert.match(checkEmailDraft("Hello", body).join(" "), /price or discount/, body);
    }
  });
  it("refuses bullet and numbered lists", () => {
    for (const body of ["Hi\n- one\n- two", "Hi\n* one", "Hi\n1. one\n2. two", "Hi\n• one"]) {
      assert.match(checkEmailDraft("Hello", body).join(" "), /list/, body);
    }
  });
});

describe("checkOutreachEmail", () => {
  const alerted = new Set([open.changeKey]);

  it("accepts a good email to the address on file after the alert", () => {
    assert.deepEqual(checkOutreachEmail(open, good, alerted), []);
  });
  it("refuses an email before the alert for this change is posted", () => {
    assert.match(checkOutreachEmail(open, good, new Set()).join(" "), /Post the alert first/);
    assert.match(checkOutreachEmail(open, good, new Set(["c1|MOVED|other.example"])).join(" "), /Post the alert first/);
  });
  it("refuses another recipient", () => {
    assert.match(
      checkOutreachEmail(open, { ...good, to: "dana@old.example" }, alerted).join(" "),
      /dana\.whitlock@new\.example/,
    );
  });
  it("refuses when the rules do not allow OUTREACH", () => {
    assert.match(checkOutreachEmail(blocked, good, new Set([blocked.changeKey])).join(" "), /OUTREACH is not allowed/);
  });
  it("lists every problem at once", () => {
    const problems = checkOutreachEmail(open, { to: "x@y.example", subject: "Re: hi", body: "Save 10%." }, new Set());
    assert.equal(problems.length, 4);
  });
});
