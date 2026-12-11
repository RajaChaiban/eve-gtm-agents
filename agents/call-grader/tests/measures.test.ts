import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  competitorMentions,
  computeMeasures,
  countRepQuestions,
  gradability,
  longestRepMonologue,
  measureFlags,
  repTalkShare,
  wordCount,
  wordsBySpeaker,
} from "../agent/lib/rules.ts";
import { TARGETS } from "../agent/lib/talk-track.ts";
import { call, prospect, rep } from "./helpers.ts";

const words = (count: number) => Array.from({ length: count }, (_, index) => `w${index}`).join(" ");

describe("wordCount", () => {
  it("counts runs of text that contain a letter or digit", () => {
    assert.equal(wordCount("How do you deploy today?"), 5);
    assert.equal(wordCount("  45   minutes,\n twice "), 3);
    assert.equal(wordCount("home-grown scripts"), 2);
  });
  it("ignores lone punctuation and empty text", () => {
    assert.equal(wordCount("down — on a Friday"), 4);
    assert.equal(wordCount(""), 0);
    assert.equal(wordCount("  ...  "), 0);
  });
});

describe("wordsBySpeaker and repTalkShare", () => {
  it("adds up words per side across several speakers", () => {
    const transcript = call([rep("one two three"), prospect("four"), rep("five six", "Rep Two"), prospect("seven eight")]);
    assert.deepEqual(wordsBySpeaker(transcript), { rep: 5, prospect: 3 });
    assert.equal(repTalkShare(transcript), 0.63);
  });
  it("is 0 for an empty call and 1 when only the rep spoke", () => {
    assert.equal(repTalkShare(call([])), 0);
    assert.equal(repTalkShare(call([rep("hello there")])), 1);
    assert.equal(repTalkShare(call([prospect("hello there")])), 0);
  });
});

describe("countRepQuestions", () => {
  it("counts question marks in rep turns only", () => {
    const transcript = call([
      rep("How do you deploy? Who owns it?"),
      prospect("Why do you ask?"),
      rep("No reason."),
      rep("Really??", "Rep Two"),
    ]);
    assert.equal(countRepQuestions(transcript), 3);
  });
  it("is 0 when the rep asked nothing", () => {
    assert.equal(countRepQuestions(call([rep("Let me tell you about Harbor."), prospect("Okay?")])), 0);
  });
});

describe("longestRepMonologue", () => {
  it("joins back-to-back rep turns and reports where the run starts", () => {
    const transcript = call([
      rep(words(10)),
      prospect("ok"),
      rep(words(20)),
      rep(words(15), "Rep Two"),
      prospect("ok"),
      rep(words(30)),
    ]);
    assert.deepEqual(longestRepMonologue(transcript), { words: 35, startTurn: 3 });
  });
  it("keeps the earlier run on a tie", () => {
    const transcript = call([rep(words(8)), prospect("ok"), rep(words(8))]);
    assert.deepEqual(longestRepMonologue(transcript), { words: 8, startTurn: 1 });
  });
  it("is zero with no start when no rep spoke", () => {
    assert.deepEqual(longestRepMonologue(call([prospect("hello")])), { words: 0, startTurn: null });
    assert.deepEqual(longestRepMonologue(call([])), { words: 0, startTurn: null });
  });
});

describe("competitorMentions", () => {
  const competitors = [
    { name: "Driftline", aliases: ["Driftline", "Drift Line"] },
    { name: "Portico Cloud", aliases: ["Portico Cloud", "Portico"] },
    { name: "Quayside", aliases: ["Quayside"] },
  ];
  it("counts whole-word mentions by side, any case, with aliases", () => {
    const transcript = call([
      prospect("We use DRIFTLINE. Drift  Line is fine."),
      rep("Driftline's pricing is public."),
      prospect("Portico Cloud is cheaper. Portico said so."),
    ]);
    assert.deepEqual(competitorMentions(transcript, competitors), [
      { name: "Driftline", total: 3, byRep: 1, byProspect: 2 },
      { name: "Portico Cloud", total: 2, byRep: 0, byProspect: 2 },
    ]);
  });
  it("treats a hyphen like a space in a two-word name", () => {
    const transcript = call([prospect("We moved off Drift-Line last year, and DRIFT‑LINE before that.")]);
    assert.deepEqual(competitorMentions(transcript, competitors), [
      { name: "Driftline", total: 2, byRep: 0, byProspect: 2 },
    ]);
  });
  it("does not count a name inside another word", () => {
    const transcript = call([rep("The porticos and the Quaysiders were there."), prospect("A driftliner?")]);
    assert.deepEqual(competitorMentions(transcript, competitors), []);
  });
  it("uses the talk-track list by default", () => {
    assert.deepEqual(competitorMentions(call([prospect("We saw Quayside.")])), [
      { name: "Quayside", total: 1, byRep: 0, byProspect: 1 },
    ]);
  });
});

describe("measureFlags and computeMeasures", () => {
  // Talk share is judged on the exact word counts, not on the rounded repTalkShare.
  const base = {
    repWords: 600,
    prospectWords: 400,
    repTalkShare: TARGETS.maxRepTalkShare,
    repQuestions: TARGETS.minRepQuestions,
    longestRepMonologueWords: TARGETS.maxMonologueWords,
    longestRepMonologueTurn: 1,
    competitorMentions: [],
  };
  it("flags nothing exactly on the targets", () => {
    assert.deepEqual(measureFlags(base), []);
  });
  it("flags a talk share just over the target that rounds down to it", () => {
    const flags = measureFlags({ ...base, repWords: 604, prospectWords: 396, repTalkShare: 0.6 });
    assert.deepEqual(
      flags.map((flag) => flag.measure),
      ["talk_share"],
    );
    assert.match(flags[0]!.message, /60\.4% of the words/);
  });
  it("flags each measure just past its target", () => {
    const flags = measureFlags({
      ...base,
      repWords: 610,
      prospectWords: 390,
      repQuestions: TARGETS.minRepQuestions - 1,
      longestRepMonologueWords: TARGETS.maxMonologueWords + 1,
    });
    assert.deepEqual(
      flags.map((flag) => flag.measure),
      ["talk_share", "questions", "monologue"],
    );
    assert.match(flags[0]!.message, /61%/);
    assert.match(flags[2]!.message, /121 words from turn 1/);
  });
  it("puts all the measures together", () => {
    const transcript = call([rep(`${words(130)} right?`), prospect("We use Quayside today.")]);
    const measures = computeMeasures(transcript);
    assert.equal(measures.repWords, 131);
    assert.equal(measures.prospectWords, 4);
    assert.equal(measures.repTalkShare, 0.97);
    assert.equal(measures.repQuestions, 1);
    assert.equal(measures.longestRepMonologueWords, 131);
    assert.equal(measures.longestRepMonologueTurn, 1);
    assert.equal(measures.competitorMentions[0]?.name, "Quayside");
    assert.deepEqual(
      measures.flags.map((flag) => flag.measure),
      ["talk_share", "questions", "monologue"],
    );
  });
  it("raises no flags for a call that cannot be graded", () => {
    assert.deepEqual(computeMeasures(call([])).flags, []);
    assert.deepEqual(computeMeasures(call([rep(`${words(130)} hello`)])).flags, []);
  });
});

describe("gradability", () => {
  it("accepts a two-sided call with enough words", () => {
    assert.deepEqual(gradability(call([rep(words(40)), prospect(words(20))])), { gradable: true });
  });
  it("rejects an empty transcript", () => {
    assert.deepEqual(gradability(call([])), { gradable: false, reason: "The transcript is empty." });
  });
  it("rejects a call with only one side", () => {
    const voicemail = gradability(call([rep(words(80))]));
    const noRep = gradability(call([prospect(words(80))]));
    assert.equal(voicemail.gradable, false);
    assert.equal(noRep.gradable, false);
    assert.match(voicemail.gradable ? "" : voicemail.reason, /No prospect speech/);
    assert.match(noRep.gradable ? "" : noRep.reason, /No rep speech/);
  });
  it("rejects a call that is too short, and counts turns of punctuation as silence", () => {
    const short = gradability(call([rep(words(30)), prospect(words(29))]));
    assert.equal(short.gradable, false);
    assert.match(short.gradable ? "" : short.reason, /59 words/);
    assert.equal(gradability(call([rep(words(80)), prospect("...")])).gradable, false);
  });
});
