import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { SAMPLE_REQUESTS, sampleRequest } from "../agent/lib/fixtures.ts";
import { ROUTES } from "../agent/lib/routes.ts";
import {
  detectInputs,
  keywordVerdict,
  matchRoutes,
  missingInputs,
  validateDecision,
  validateHandOff,
} from "../agent/lib/rules.ts";
import { AGENT_NAMES } from "../agent/lib/types.ts";

const agentsDir = join(import.meta.dirname, "..", "..");

describe("sample requests", () => {
  it("has at least 15 records with unique ids", () => {
    assert.ok(SAMPLE_REQUESTS.length >= 15);
    assert.equal(new Set(SAMPLE_REQUESTS.map((request) => request.id)).size, SAMPLE_REQUESTS.length);
    assert.throws(() => sampleRequest("nope"));
  });

  it("uses only .example domains", () => {
    const text = SAMPLE_REQUESTS.map((request) => request.text).join("\n");
    const domains = text.match(/[a-z0-9-]+\.(example|com|io|net|org|dev)\b/gi) ?? [];
    assert.ok(domains.length >= 5);
    for (const domain of domains) assert.match(domain, /\.example$/);
  });

  it("does not borrow a real or stock sample company name", () => {
    const text = [...SAMPLE_REQUESTS.map((request) => request.text), ...ROUTES.flatMap((route) => route.examples)].join("\n");
    assert.doesNotMatch(text, /fjordline|northwind/i);
  });

  it("covers every single-message outcome and every agent", () => {
    // NEEDS_INPUT only follows an unanswered clarifying question, so no single request expects it.
    for (const outcome of ["ROUTE", "CLARIFY", "NO_FIT"]) {
      assert.ok(SAMPLE_REQUESTS.some((request) => request.expected.outcome === outcome), outcome);
    }
    for (const agent of AGENT_NAMES) {
      assert.ok(SAMPLE_REQUESTS.some((request) => request.expected.agent === agent), agent);
    }
  });

  it("names an agent exactly when the expected outcome is ROUTE", () => {
    for (const request of SAMPLE_REQUESTS) {
      assert.equal(request.expected.agent !== null, request.expected.outcome === "ROUTE", request.id);
    }
  });

  it("covers the edge cases the rules once got wrong", () => {
    for (const id of [
      "pasted-transcript",
      "lead-seller-email-only",
      "two-unrelated-tasks",
      "closed-won-review",
      "reply-with-id",
      "lost-deal",
      "call-with-id",
    ]) {
      assert.doesNotThrow(() => sampleRequest(id), id);
    }
  });
});

describe("rules against the sample requests", () => {
  for (const request of SAMPLE_REQUESTS) {
    it(`${request.id}: keyword verdict is ${request.keyword}`, () => {
      assert.equal(keywordVerdict(matchRoutes(request.text)), request.keyword);
    });
  }

  it("accepts NO_FIT for every NO_FIT record", () => {
    for (const request of SAMPLE_REQUESTS) {
      if (request.expected.outcome !== "NO_FIT") continue;
      assert.deepEqual(
        validateDecision({ outcome: "NO_FIT", agent: null, question: null }, request.text),
        { ok: true },
        request.id,
      );
    }
  });

  it("lets every ROUTE record be handed off with its own text as the message", () => {
    for (const request of SAMPLE_REQUESTS) {
      if (request.expected.agent === null) continue;
      assert.deepEqual(validateHandOff(request.expected.agent, request.text), { ok: true }, request.id);
    }
  });

  it("puts the expected agent among the keyword candidates for every ROUTE record", () => {
    for (const request of SAMPLE_REQUESTS) {
      if (request.expected.agent === null) continue;
      const agents = matchRoutes(request.text).map((match) => match.agent);
      assert.ok(agents.includes(request.expected.agent), `${request.id}: ${agents.join(", ")}`);
    }
  });

  it("ranks the expected agent first when the keyword verdict is single", () => {
    for (const request of SAMPLE_REQUESTS) {
      if (request.expected.agent === null || request.keyword !== "single") continue;
      assert.equal(matchRoutes(request.text)[0]!.agent, request.expected.agent, request.id);
    }
  });

  it("refuses to hand off the records that lack a required input", () => {
    for (const [id, agent, missing] of [
      ["lead-without-email", "lead-qualifier", "lead_email"],
      ["lead-seller-email-only", "lead-qualifier", "lead_email"],
      ["reply-without-id", "reply-triage", "reply_id"],
      ["lost-deal-without-id", "deal-postmortem", "opportunity_id"],
    ] as const) {
      const text = sampleRequest(id).text;
      assert.deepEqual(missingInputs(agent, text), [missing], id);
      assert.equal(validateHandOff(agent, text).ok, false, id);
      assert.deepEqual(validateDecision({ outcome: "NEEDS_INPUT", agent, question: null }, text), { ok: true }, id);
    }
  });

  it("routes a call with no id, because call-grader can look it up", () => {
    const request = sampleRequest("call-without-id");
    assert.deepEqual(detectInputs(request.text).callIds, []);
    assert.deepEqual(request.expected, { outcome: "ROUTE", agent: "call-grader" });
  });

  it("finds no call id in a pasted transcript, timestamps and numbered speakers included", () => {
    const text = sampleRequest("pasted-transcript").text;
    assert.match(text, /\[00:01\] Speaker 1:/);
    assert.deepEqual(detectInputs(text).callIds, []);
    // Its keyword verdict comes from "discovery call", never from the word "transcript".
    assert.deepEqual(matchRoutes(text).flatMap((match) => match.matchedSignals), ["discovery call"]);
  });

  it("finds both agents for the overlapping record, which is why the model decides", () => {
    const request = sampleRequest("reply-or-follow-up");
    const agents = matchRoutes(request.text).map((match) => match.agent);
    assert.ok(agents.includes("reply-triage") && agents.includes("follow-up-drafter"));
  });

  it("shows the keyword count is wrong for a win review: it sees only the opportunity id", () => {
    const request = sampleRequest("closed-won-review");
    assert.equal(matchRoutes(request.text)[0]?.agent, "deal-postmortem");
    assert.equal(request.expected.outcome, "NO_FIT");
  });

  it("names records the peers have, in ROUTE records that carry an id", () => {
    let checked = 0;
    for (const request of SAMPLE_REQUESTS) {
      if (request.expected.agent === null) continue;
      const fixtures = readFileSync(join(agentsDir, request.expected.agent, "agent", "lib", "fixtures.ts"), "utf8");
      const detected = detectInputs(request.text);
      for (const id of [...detected.callIds, ...detected.opportunityIds, ...detected.replyIds]) {
        assert.ok(fixtures.includes(`"${id}"`), `${request.id}: ${id} is not in ${request.expected.agent}'s fixtures`);
        checked += 1;
      }
    }
    assert.ok(checked >= 3);
  });
});
