import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { normalizeCallId } from "../agent/lib/fixture-provider.ts";
import { CALLS } from "../agent/lib/fixtures.ts";
import { getCallProvider } from "../agent/lib/providers.ts";
import { checkJudgments, computeMeasures, findQuote, gradability } from "../agent/lib/rules.ts";
import { COMPETITORS, CUSTOMER_STORIES, RUBRIC } from "../agent/lib/talk-track.ts";

const provider = getCallProvider();
const byId = (id: string) => CALLS.find((transcript) => transcript.id === id)!;
const flagsOf = (id: string) => computeMeasures(byId(id)).flags.map((flag) => flag.measure);
const ids = (calls: { id: string }[]) => calls.map((summary) => summary.id);

describe("fixture provider", () => {
  it("normalizes call ids", () => {
    assert.equal(normalizeCallId("  call-1001 "), "CALL-1001");
  });
  it("gets a call by id, ignoring case and spaces", async () => {
    assert.equal((await provider.getCall(" call-1004 "))?.account.name, "Larkspur Pay");
  });
  it("returns null, not an error, for an unknown id", async () => {
    assert.equal(await provider.getCall("CALL-9999"), null);
    assert.equal(await provider.getCall(""), null);
  });
  it("lists every call, newest first", async () => {
    const calls = await provider.listCalls();
    assert.equal(calls.length, CALLS.length);
    const dates = calls.map((summary) => summary.date);
    assert.deepEqual(dates, [...dates].sort().reverse());
    assert.equal(calls[0]!.id, "CALL-1011");
  });
  it("filters by rep and by account name or domain", async () => {
    assert.deepEqual(ids(await provider.listCalls({ rep: "tobias" })), ["CALL-1009", "CALL-1005", "CALL-1002"]);
    assert.deepEqual(ids(await provider.listCalls({ account: "LARKSPUR" })), ["CALL-1004"]);
    assert.deepEqual(ids(await provider.listCalls({ account: "saltmarsh.example" })), ["CALL-1003"]);
    assert.deepEqual(await provider.listCalls({ rep: "dana", account: "larkspur" }), []);
    assert.equal((await provider.listCalls({ rep: "  " })).length, CALLS.length);
  });
  it("marks calls that cannot be graded in the list", async () => {
    const calls = await provider.listCalls();
    const ungradable = ids(calls.filter((summary) => !summary.gradable));
    assert.deepEqual(ungradable.sort(), ["CALL-1005", "CALL-1006", "CALL-1011"]);
  });
});

describe("fixture data", () => {
  it("has 8 to 15 calls with unique ids", () => {
    assert.ok(CALLS.length >= 8 && CALLS.length <= 15);
    assert.equal(new Set(ids([...CALLS])).size, CALLS.length);
    for (const transcript of CALLS) assert.match(transcript.id, /^CALL-\d{4}$/);
  });
  it("uses only .example domains and real dates", () => {
    for (const transcript of CALLS) {
      assert.match(transcript.account.domain, /\.example$/);
      assert.match(transcript.date, /^\d{4}-\d{2}-\d{2}$/);
      assert.ok(!Number.isNaN(Date.parse(transcript.date)));
    }
  });
  it("gives every turn a name and text, and has the owning rep speak in gradable calls", () => {
    for (const transcript of CALLS) {
      for (const turn of transcript.turns) {
        assert.ok(turn.name.trim() !== "" && turn.text.trim() !== "", transcript.id);
      }
      if (gradability(transcript).gradable) {
        const ownerSpoke = transcript.turns.some((turn) => turn.speaker === "rep" && turn.name === transcript.rep);
        assert.ok(ownerSpoke, transcript.id);
      }
    }
  });
  it("covers the edge cases the rules must handle", () => {
    assert.deepEqual(flagsOf("CALL-1001"), []);
    assert.deepEqual(flagsOf("CALL-1002"), ["talk_share", "questions", "monologue"]);
    assert.deepEqual(flagsOf("CALL-1004"), ["talk_share"]);
    assert.deepEqual(flagsOf("CALL-1008"), ["questions"]);
    assert.equal(gradability(byId("CALL-1005")).gradable, false);
    assert.equal(gradability(byId("CALL-1006")).gradable, false);
    assert.equal(gradability(byId("CALL-1009")).gradable, true);
    // Two-sided but too short: the word minimum, not an empty side, makes it ungradable.
    const short = gradability(byId("CALL-1011"));
    assert.match(short.gradable ? "" : short.reason, /grading needs at least 60/);
    assert.deepEqual(computeMeasures(byId("CALL-1011")).flags, []);
    assert.ok(computeMeasures(byId("CALL-1007")).repTalkShare < 0.45);
    // Two reps and two prospects on one call.
    const speakers = new Set(byId("CALL-1004").turns.map((turn) => `${turn.speaker}:${turn.name}`));
    assert.equal(speakers.size, 4);
  });
  it("counts competitors by side, including the two-word and split spellings", () => {
    assert.deepEqual(computeMeasures(byId("CALL-1004")).competitorMentions, [
      { name: "Driftline", total: 4, byRep: 1, byProspect: 3 },
      { name: "Portico Cloud", total: 5, byRep: 2, byProspect: 3 },
    ]);
    assert.deepEqual(computeMeasures(byId("CALL-1002")).competitorMentions, [
      { name: "Driftline", total: 4, byRep: 3, byProspect: 1 },
    ]);
    assert.deepEqual(computeMeasures(byId("CALL-1003")).competitorMentions, []);
  });
  it("has a call where the rep plays back the prospect's words, says 24/7, and the prospect names an ordinal date", () => {
    const transcript = byId("CALL-1010");
    const pain = checkJudgments(
      transcript,
      [
        {
          criterionId: "confirmed_pain",
          evidenceQuote: "our deploys take forty five minutes every time",
          reasoning: "Played back.",
          score: "met",
        },
      ],
      RUBRIC.filter((criterion) => criterion.id === "confirmed_pain"),
    );
    assert.deepEqual(pain.problems, []);
    assert.equal(pain.criteria[0]!.evidenceSpeaker, transcript.rep);

    const nextStep = (evidenceQuote: string) =>
      checkJudgments(
        transcript,
        [{ criterionId: "next_step", evidenceQuote, reasoning: "A next step.", score: "met" }],
        RUBRIC.filter((criterion) => criterion.id === "next_step"),
      ).problems;
    assert.deepEqual(nextStep("Yes. March 19th at 10am works for us."), []);
    assert.equal(nextStep("Our support team is there 24/7 if you need us.").length, 1);
  });
  it("finds straight-quote evidence in a transcript exported with curly quotes", () => {
    const call = byId("CALL-1007");
    const quoted = findQuote('Last sprint three features slipped because staging was "taken".', call);
    assert.equal(quoted.ok && quoted.turn, 2);
    assert.equal(findQuote("took the booking page down for ninety minutes - on a Friday afternoon", call).ok, true);
    assert.equal(
      findQuote("I spent the weekend writing to customers. It's the second outage this quarter.", call).ok,
      true,
    );
  });
});

describe("talk-track data", () => {
  it("has about six criteria with unique ids and positive points", () => {
    assert.ok(RUBRIC.length >= 5 && RUBRIC.length <= 7);
    assert.equal(new Set(RUBRIC.map((criterion) => criterion.id)).size, RUBRIC.length);
    for (const criterion of RUBRIC) {
      assert.match(criterion.id, /^[a-z_]+$/);
      assert.ok(criterion.points > 0);
    }
  });
  it("lists each competitor's own name among its aliases", () => {
    for (const competitor of COMPETITORS) assert.ok(competitor.aliases.includes(competitor.name));
  });
  it("has the customer stories that reps in the fixtures cite", () => {
    const names = CUSTOMER_STORIES.map((story) => story.customer);
    assert.ok(names.includes("Tallgrass Software") && names.includes("Copperline Health"));
  });
});
