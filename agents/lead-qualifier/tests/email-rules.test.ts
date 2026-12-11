import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { approvalPrompt, checkEmailDraft, checkSend, EMAIL_LIMITS } from "../agent/lib/email-rules.ts";
import { buildRecord, type OutboxRecord } from "../agent/lib/outbox.ts";
import { getLeadDataProvider } from "../agent/lib/providers.ts";
import { evaluateRules, leadId } from "../agent/lib/rules.ts";
import type { LeadForm } from "../agent/lib/types.ts";

const words = (count: number) => Array.from({ length: count }, () => "word").join(" ");

const subject = "Replacing your deploy scripts with Harbor";
const body =
  "Hi Priya,\n\nYou asked whether Harbor can replace your own deploy scripts. " +
  "Could we talk for 30 minutes this week or next? Send two times that suit you.\n\nThe Harbor team";

const priya: LeadForm = {
  name: "Priya Raman",
  email: "priya.raman@tallgrass.example",
  company: "Tallgrass Software",
  jobTitle: "VP Engineering",
  message: "Our deploys take 40 minutes. Can Harbor replace our own deploy scripts?",
};

async function send(
  lead: LeadForm,
  patch: { leadId?: string; subject?: string; body?: string } = {},
  earlierSend?: OutboxRecord,
) {
  const enrichment = await getLeadDataProvider().enrichLead(lead.email);
  return checkSend({ leadId: leadId(lead), lead, subject, body, ...patch }, enrichment, earlierSend);
}

describe("checkEmailDraft", () => {
  it("accepts a short plain email", () => {
    assert.deepEqual(checkEmailDraft(subject, body), []);
  });

  it("counts words at the limits", () => {
    assert.deepEqual(checkEmailDraft(words(EMAIL_LIMITS.maxSubjectWords), words(EMAIL_LIMITS.maxBodyWords)), []);
    assert.match(checkEmailDraft(subject, words(121)).join(" "), /body has 121 words; the limit is 120/);
    assert.match(checkEmailDraft(words(9), body).join(" "), /subject has 9 words; the limit is 8/);
    assert.equal(checkEmailDraft(words(9), words(600)).length, 2);
  });

  it("rejects a reply prefix on the subject", () => {
    for (const bad of ["Re: your request", "RE:deploys", " re : hello", "Fwd: deploys"]) {
      assert.match(checkEmailDraft(bad, body).join(" "), /Re:/, bad);
    }
    assert.deepEqual(checkEmailDraft("Regarding your deploys", body), []);
  });

  it("rejects prices and discounts", () => {
    for (const bad of [
      "Harbor starts at $49 a month.",
      "It costs 200 USD.",
      "We can offer 20% off.",
      "That is 15 percent less.",
      "I can add a discount.",
      "Plans from €30.",
      "It is USD 500 a month.",
      "That is EUR40.",
      "Plans start at 5k per month.",
      "It is 12 per seat.",
      "Teams pay 300/year.",
      "We can do half off.",
      "Take 50 off your first bill.",
    ]) {
      assert.match(checkEmailDraft(subject, bad).join(" "), /price or discount/, bad);
    }
    for (const fine of [
      "Can we talk for 30 minutes about your 40-minute deploys?",
      "You ship 3 products and deploy 20 times a day.",
      "Could we talk for 30 minutes a week from now?",
    ]) {
      assert.deepEqual(checkEmailDraft(subject, fine), [], fine);
    }
  });

  it("rejects a subject with a line break", () => {
    for (const bad of ["Hello\r\nBcc: evil@x.example", "Hello\nthere", "Hello\rthere"]) {
      assert.match(checkEmailDraft(bad, body).join(" "), /subject must be one line/, JSON.stringify(bad));
    }
  });

  it("rejects bullet lists and an empty subject or body", () => {
    assert.match(checkEmailDraft(subject, "Hi Priya,\n- fast deploys\n- previews").join(" "), /bullet/);
    assert.match(checkEmailDraft(subject, "Hi Priya,\n1. fast deploys\n2. previews").join(" "), /bullet/);
    assert.deepEqual(checkEmailDraft(subject, "Hi Priya - thanks for writing."), []);
    assert.equal(checkEmailDraft(" ", " ").length, 2);
  });
});

describe("checkSend", () => {
  it("accepts a qualified lead and sends to the form's email", async () => {
    assert.deepEqual(await send({ ...priya, email: " Priya.Raman@Tallgrass.example " }), {
      ok: true,
      email: { to: "priya.raman@tallgrass.example", leadId: leadId(priya), subject, body },
    });
  });

  it("refuses a second reply to a lead that already has one recorded", async () => {
    const earlier = buildRecord(
      "session_1:call_1",
      { to: "priya.raman@tallgrass.example", leadId: leadId(priya), subject, body },
      new Date("2026-01-05T10:00:00.000Z"),
    );
    const result = await send(priya, {}, earlier);
    assert.equal(result.ok, false);
    assert.match(
      result.ok ? "" : result.problems.join(" "),
      /A reply to this lead is already recorded \(outbox id session_1:call_1\)/,
    );
  });

  it("refuses a lead whose rules block QUALIFIED", async () => {
    const jonas = { ...priya, name: "Jonas Eld", email: "jonas.eld@pixelpine.example", company: "Pixel & Pine Studio" };
    const result = await send(jonas);
    assert.equal(result.ok, false);
    assert.match(result.ok ? "" : result.problems.join(" "), /rules do not allow QUALIFIED.*too small/);
  });

  it("refuses a form that differs from the one enrich_lead saw", async () => {
    // enrich_lead saw a blank message; the model filled one in afterwards.
    const result = await send(priya, { leadId: leadId({ ...priya, message: "" }) });
    assert.equal(result.ok, false);
    assert.match(result.ok ? "" : result.problems.join(" "), /leadId does not match/);
  });

  it("refuses a draft over the limits and lists every problem", async () => {
    const result = await send(priya, { subject: "Re: pricing", body: `${words(600)} $49` });
    assert.equal(result.ok, false);
    assert.equal(result.ok ? 0 : result.problems.length, 3);
  });

  it("refuses a form with no usable email", async () => {
    const result = await send({ ...priya, email: "not an email" });
    assert.equal(result.ok, false);
  });
});

describe("approvalPrompt", () => {
  it("shows the approver the recipient, subject, word count and whole body", () => {
    const text = approvalPrompt({ to: "priya.raman@tallgrass.example", subject, body });
    assert.match(text, /^Send this email to priya\.raman@tallgrass\.example\?/);
    assert.ok(text.includes(`Subject: ${subject}`));
    assert.ok(text.includes(`Body (${body.trim().split(/\s+/).length} words):`));
    assert.ok(text.endsWith(body));
  });
});
