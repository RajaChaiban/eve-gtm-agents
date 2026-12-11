import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { gradingSchema } from "../agent/lib/schemas.ts";
import {
  approvalPrompt,
  bandFor,
  buildScorecard,
  checkCoaching,
  checkJudgments,
  cleanQuote,
  coachingFocuses,
  computeTotal,
  containsDate,
  findQuote,
  normalizeText,
  openFocuses,
  pointsFor,
} from "../agent/lib/rules.ts";
import { CALLS } from "../agent/lib/fixtures.ts";
import { RUBRIC } from "../agent/lib/talk-track.ts";
import type { CoachingPoint, Judgment } from "../agent/lib/types.ts";
import { call, prospect, rep, strongCallJudgments, twoCoachingPoints, withJudgment } from "./helpers.ts";

const strongCall = CALLS.find((transcript) => transcript.id === "CALL-1001")!;
const advice = "Ask one more question about the cost before you move on to the product.";

describe("normalizeText and cleanQuote", () => {
  it("ignores case, spacing, and curly quotes and dashes", () => {
    assert.equal(normalizeText("  It’s  “taken” —\n on a Friday "), "it's \"taken\" - on a friday");
  });
  it("drops quotation marks wrapped around a quote", () => {
    assert.equal(cleanQuote('"How do you deploy today?"'), "how do you deploy today?");
    assert.equal(cleanQuote("“How do you deploy today?”"), "how do you deploy today?");
  });
});

describe("findQuote", () => {
  const transcript = call([
    rep("Thanks for joining. How do you deploy today?"),
    prospect("It’s all scripts.  Nobody likes touching them — honestly."),
    rep("This item is it, I think."),
  ]);
  it("finds a verbatim quote and says who said it", () => {
    assert.deepEqual(findQuote("How do you deploy today?", transcript), {
      ok: true,
      turn: 1,
      speaker: "rep",
      name: "Rep One",
    });
  });
  it("matches across case, spacing and quote style", () => {
    const found = findQuote("it's all scripts. nobody likes touching them - honestly", transcript);
    assert.equal(found.ok && found.turn, 2);
    assert.equal(found.ok && found.speaker, "prospect");
  });
  it("rejects a reworded quote", () => {
    const found = findQuote("How are you deploying today?", transcript);
    assert.equal(found.ok, false);
    assert.match(found.ok ? "" : found.problem, /not in the transcript/);
  });
  it("rejects a quote with an ellipsis or one joined from two turns", () => {
    assert.equal(findQuote("Thanks for joining ... deploy today?", transcript).ok, false);
    assert.equal(findQuote("How do you deploy today? It's all scripts.", transcript).ok, false);
  });
  it("rejects a quote that starts or ends inside a word", () => {
    assert.equal(findQuote("his item is it", transcript).ok, false);
    assert.equal(findQuote("This item is i", transcript).ok, false);
    assert.equal(findQuote("This item is it", transcript).ok, true);
  });
  it("prefers a turn by the wanted side when both sides said the words", () => {
    const echo = call([
      prospect("our deploys take forty five minutes every time"),
      rep("So our deploys take forty five minutes every time, is that right?"),
    ]);
    const any = findQuote("deploys take forty five minutes", echo);
    assert.equal(any.ok && any.turn, 1);
    const fromRep = findQuote("deploys take forty five minutes", echo, "rep");
    assert.equal(fromRep.ok && fromRep.turn, 2);
    assert.equal(fromRep.ok && fromRep.speaker, "rep");
    // No rep turn has the words: the prospect turn is still found.
    const onlyProspect = findQuote("forty five minutes every time", call([prospect("forty five minutes every time")]), "rep");
    assert.equal(onlyProspect.ok && onlyProspect.speaker, "prospect");
  });
  it("rejects quotes that are too short or too long", () => {
    const short = findQuote("deploy today?", transcript);
    assert.match(short.ok ? "" : short.problem, /2 words; quote at least 4/);
    const long = findQuote(Array.from({ length: 61 }, () => "word").join(" "), transcript);
    assert.match(long.ok ? "" : long.problem, /61 words; quote at most 60/);
    assert.equal(findQuote("", transcript).ok, false);
  });
});

describe("containsDate", () => {
  it("accepts weekdays and calendar dates", () => {
    for (const text of [
      "on Thursday, March 12 at 10am",
      "Monday the 16th works",
      "call you back tomorrow",
      "the 3rd of April",
      "on 12 Mar",
      "May 4 at noon",
      "by 3/12",
      "2026-03-12",
      "let's meet June 3rd",
      "May 3rd works",
      "march 12th",
      "Shall we do the demo on March 12th at 10am?",
      "on the 21st",
      "by 12/3/2026",
    ]) {
      assert.equal(containsDate(text), true, text);
    }
  });
  it("rejects ratios, idioms and ordinals that are not dates", () => {
    for (const text of [
      "we need 24/7 support",
      "Our support team is there 24/7 if you need us.",
      "we are on 24/7 support",
      "9/10 deploys fail",
      "version 3/4",
      "the 1st thing we do",
      "for the 2nd time this year",
      "on 13/45",
      "2026-13-45",
      "March 45",
      // A fraction or a count after a preposition, and "may" the verb.
      "by 2/3 of the team",
      "we went from 9/10 failures",
      "may 10 people join",
      "on 3/4 of the calls",
      "may 3 reps join",
    ]) {
      assert.equal(containsDate(text), false, text);
    }
  });
  it("still accepts a date followed by a verb or a time", () => {
    for (const text of [
      "on 3/12 works for me",
      "by 3/12 is fine",
      "May 10 sounds good",
      "from 3/12 to 3/14",
      "on 3/12 at 10am",
      "by 3/12, thanks",
    ]) {
      assert.equal(containsDate(text), true, text);
    }
  });
  it("rejects vague timing and numbers that are not dates", () => {
    for (const text of [
      "next week sometime",
      "I will follow up soon",
      "we may reconnect later",
      "in two weeks",
      "version 2.5 is out",
      "45 minutes, one time in five",
      "",
    ]) {
      assert.equal(containsDate(text), false, text);
    }
  });
});

describe("pointsFor, bandFor and computeTotal", () => {
  it("gives all, half or no points", () => {
    assert.equal(pointsFor("met", 3), 3);
    assert.equal(pointsFor("partly", 3), 1.5);
    assert.equal(pointsFor("not_met", 3), 0);
  });
  it("bands on the exact share, not on the rounded percent", () => {
    const rubric = [
      { id: "a", title: "A", description: "", points: 159, evidenceFrom: "either" as const },
      { id: "b", title: "B", description: "", points: 41, evidenceFrom: "either" as const },
    ];
    const judgments = [
      { criterionId: "a", score: "met" as const },
      { criterionId: "b", score: "not_met" as const },
    ];
    // 159 of 200 is 79.5%: below the 80% edge, so mixed, and the percent never rounds up past it.
    assert.deepEqual(computeTotal(judgments, rubric), { total: 159, max: 200, percent: 79, band: "mixed" });
  });
  it("puts the band edges at 80 and 50 percent", () => {
    assert.equal(bandFor(100), "strong");
    assert.equal(bandFor(80), "strong");
    assert.equal(bandFor(79), "mixed");
    assert.equal(bandFor(50), "mixed");
    assert.equal(bandFor(49), "needs_work");
    assert.equal(bandFor(0), "needs_work");
  });
  it("adds up the talk-track rubric", () => {
    assert.deepEqual(computeTotal(strongCallJudgments), { total: 14, max: 14, percent: 100, band: "strong" });
    const mixed = withJudgment(
      withJudgment(strongCallJudgments, { criterionId: "next_step", score: "partly" }),
      { criterionId: "customer_story", score: "not_met" },
    );
    assert.deepEqual(computeTotal(mixed), { total: 10.5, max: 14, percent: 75, band: "mixed" });
  });
  it("scores a missing criterion as 0 and ignores unknown ids", () => {
    const judgments = [
      { criterionId: "confirmed_pain", score: "met" as const },
      { criterionId: "made_up", score: "met" as const },
    ];
    assert.deepEqual(computeTotal(judgments), { total: 3, max: 14, percent: 21, band: "needs_work" });
    assert.deepEqual(computeTotal([], []), { total: 0, max: 0, percent: 0, band: "needs_work" });
  });
});

describe("checkJudgments", () => {
  it("accepts the reference grading of the strong call", () => {
    const check = checkJudgments(strongCall, strongCallJudgments);
    assert.deepEqual(check.problems, []);
    assert.deepEqual(
      check.criteria.map((criterion) => criterion.criterionId),
      RUBRIC.map((criterion) => criterion.id),
    );
    const pain = check.criteria[0]!;
    assert.equal(pain.evidenceTurn, 5);
    assert.equal(pain.evidenceSpeaker, "Dana Whitlock");
    assert.equal(pain.points, 3);
  });
  it("reports a missing, a repeated and an unknown criterion", () => {
    const judgments: Judgment[] = [
      ...strongCallJudgments.filter((judgment) => judgment.criterionId !== "next_step"),
      strongCallJudgments[0]!,
      { criterionId: "rapport", evidenceQuote: "", reasoning: "n/a", score: "not_met" },
    ];
    const { problems } = checkJudgments(strongCall, judgments);
    assert.equal(problems.length, 3);
    assert.ok(problems.some((problem) => /"rapport" is not a rubric criterion/.test(problem)));
    assert.ok(problems.some((problem) => /next_step: no judgment/.test(problem)));
    assert.ok(problems.some((problem) => /confirmed_pain: judged 2 times/.test(problem)));
  });
  it("rejects a quote that is not in the transcript, whatever the score", () => {
    for (const score of ["met", "partly", "not_met"] as const) {
      const judgments = withJudgment(strongCallJudgments, {
        criterionId: "deployment_setup",
        evidenceQuote: "Walk me through your whole deployment pipeline.",
        score,
      });
      const { problems, criteria } = checkJudgments(strongCall, judgments);
      assert.equal(problems.length, 1, score);
      assert.match(problems[0]!, /deployment_setup: The quote is not in the transcript/);
      assert.equal(criteria.length, RUBRIC.length - 1);
    }
  });
  it("allows an empty quote only for not_met", () => {
    const notMet = withJudgment(strongCallJudgments, {
      criterionId: "customer_story",
      evidenceQuote: " ",
      score: "not_met",
    });
    const checked = checkJudgments(strongCall, notMet);
    assert.deepEqual(checked.problems, []);
    assert.equal(checked.criteria[3]!.evidenceTurn, null);
    assert.equal(checked.criteria[3]!.points, 0);

    const partly = withJudgment(strongCallJudgments, {
      criterionId: "customer_story",
      evidenceQuote: "",
      score: "partly",
    });
    assert.match(checkJudgments(strongCall, partly).problems[0]!, /customer_story: "partly" needs an evidence quote/);
  });
  it("wants a rep quote for rep criteria, unless the score is not_met", () => {
    const prospectQuote = "Our head of security, Marcus, signs off on anything that touches production.";
    const met = withJudgment(strongCallJudgments, { criterionId: "decision_process", evidenceQuote: prospectQuote });
    assert.match(
      checkJudgments(strongCall, met).problems[0]!,
      /decision_process: the quote is from the prospect \(turn 12\)/,
    );
    const notMet = withJudgment(met, { criterionId: "decision_process", score: "not_met" });
    assert.deepEqual(checkJudgments(strongCall, notMet).problems, []);
  });
  it("accepts a prospect quote where either side may be quoted", () => {
    const judgments = withJudgment(strongCallJudgments, {
      criterionId: "next_step",
      evidenceQuote: "Thursday March 12 at 10 works. Send the invite.",
    });
    assert.deepEqual(checkJudgments(strongCall, judgments).problems, []);
  });
  it("refuses met on the next step when the quote has no date", () => {
    const transcript = call([
      rep("Let's set up a demo for your team next week sometime. I will email you some options."),
      prospect("Fine by me."),
    ]);
    const rubric = RUBRIC.filter((criterion) => criterion.id === "next_step");
    const judgment: Judgment = {
      criterionId: "next_step",
      evidenceQuote: "Let's set up a demo for your team next week sometime.",
      reasoning: "A demo was proposed.",
      score: "met",
    };
    assert.match(
      checkJudgments(transcript, [judgment], rubric).problems[0]!,
      /next_step: "met" needs a quote that contains/,
    );
    assert.deepEqual(checkJudgments(transcript, [{ ...judgment, score: "partly" }], rubric).problems, []);
  });
  it("accepts met on the next step with an ordinal date, and refuses it on 24/7", () => {
    const rubric = RUBRIC.filter((criterion) => criterion.id === "next_step");
    const transcript = call([
      rep("Shall we do the demo on March 12th at 10am?"),
      prospect("Works for me."),
      rep("Our support team is there 24/7 if you need us."),
    ]);
    const judgment = (evidenceQuote: string): Judgment => ({
      criterionId: "next_step",
      evidenceQuote,
      reasoning: "A next step.",
      score: "met",
    });
    assert.deepEqual(
      checkJudgments(transcript, [judgment("Shall we do the demo on March 12th at 10am?")], rubric).problems,
      [],
    );
    assert.match(
      checkJudgments(transcript, [judgment("Our support team is there 24/7 if you need us.")], rubric).problems[0]!,
      /needs a quote that contains the weekday or date/,
    );
  });
  it("credits a rep who plays the prospect's words back", () => {
    const rubric = RUBRIC.filter((criterion) => criterion.id === "confirmed_pain");
    const transcript = call([
      prospect("our deploys take forty five minutes every time"),
      rep("So our deploys take forty five minutes every time, is that right?"),
    ]);
    const checked = checkJudgments(
      transcript,
      [
        {
          criterionId: "confirmed_pain",
          evidenceQuote: "deploys take forty five minutes",
          reasoning: "The rep played it back.",
          score: "met",
        },
      ],
      rubric,
    );
    assert.deepEqual(checked.problems, []);
    assert.equal(checked.criteria[0]!.evidenceTurn, 2);
  });
  it("refuses met on the customer story unless the quote names a listed customer", () => {
    const vague = withJudgment(strongCallJudgments, {
      criterionId: "customer_story",
      evidenceQuote: "They moved to Harbor last year and their releases are much shorter now.",
    });
    const problems = checkJudgments(strongCall, vague).problems;
    assert.equal(problems.length, 1);
    assert.match(problems[0]!, /customer_story: "met" needs a quote that names a listed customer: Tallgrass Software/);
    assert.deepEqual(checkJudgments(strongCall, withJudgment(vague, { criterionId: "customer_story", score: "partly" })).problems, []);
    assert.deepEqual(checkJudgments(strongCall, strongCallJudgments).problems, []);

    const saltmarsh = CALLS.find((transcript) => transcript.id === "CALL-1003")!;
    const rubric = RUBRIC.filter((criterion) => criterion.id === "customer_story");
    const companiesLikeYours: Judgment = {
      criterionId: "customer_story",
      evidenceQuote: "We work with a lot of companies like yours that outgrew a checklist",
      reasoning: "A story.",
      score: "met",
    };
    assert.equal(checkJudgments(saltmarsh, [companiesLikeYours], rubric).problems.length, 1);
  });
});

describe("coaching rules", () => {
  // Each point's default advice names its focus, so two points never share advice by accident.
  const point = (focus: string, text = `${advice} (${focus.trim()})`): CoachingPoint => ({ focus, advice: text });
  const noFlags = { flags: [] };

  it("lists criteria and measures as possible focuses", () => {
    assert.deepEqual(coachingFocuses(), [
      ...RUBRIC.map((criterion) => criterion.id),
      "talk_share",
      "questions",
      "monologue",
    ]);
  });
  it("finds where a call fell short: unmet criteria, then flagged measures", () => {
    const judgments = withJudgment(
      withJudgment(strongCallJudgments, { criterionId: "next_step", score: "partly" }),
      { criterionId: "customer_story", score: "not_met" },
    );
    const flags = { flags: [{ measure: "monologue" as const, message: "long" }] };
    assert.deepEqual(openFocuses(judgments, flags), ["customer_story", "next_step", "monologue"]);
    assert.deepEqual(openFocuses(strongCallJudgments, noFlags), []);
  });
  it("accepts two points on two open focuses", () => {
    const open = ["customer_story", "next_step", "monologue"];
    assert.deepEqual(checkCoaching([point("next_step"), point("monologue")], open), []);
  });
  it("wants exactly two points", () => {
    assert.match(checkCoaching([point("next_step")], ["next_step"])[0]!, /exactly 2 coaching points; got 1/);
    assert.match(checkCoaching([point("next_step"), point("questions"), point("monologue")], [])[0]!, /got 3/);
  });
  it("rejects an unknown focus and a repeated focus", () => {
    const unknown = checkCoaching([point("rapport"), point("next_step")], []);
    assert.ok(unknown.some((problem) => /"rapport" is not/.test(problem)));
    const repeated = checkCoaching([point("next_step"), point("next_step")], []);
    assert.ok(repeated.some((problem) => /same focus/.test(problem)));
  });
  it("reads a focus without regard to spaces or case", () => {
    assert.deepEqual(checkCoaching([point(" next_step"), point("Monologue")], ["next_step", "monologue"]), []);
    const same = checkCoaching([point("next_step"), point(" NEXT_STEP ")], []);
    assert.ok(same.some((problem) => /same focus/.test(problem)));
  });
  it("rejects two points with the same advice", () => {
    const problems = checkCoaching([point("next_step", advice), point("monologue", ` ${advice.toUpperCase()} `)], []);
    assert.ok(problems.some((problem) => /same advice/.test(problem)));
  });
  it("rejects advice that is too short or too long", () => {
    const short = checkCoaching([point("next_step", "Ask for a date."), point("questions")], []);
    assert.match(short[0]!, /has 4 words; write 8 to 60/);
    const long = Array.from({ length: 61 }, () => "word").join(" ");
    assert.match(checkCoaching([point("next_step", long), point("questions")], [])[0]!, /has 61 words/);
  });
  it("makes the points aim at what is open", () => {
    const open = ["customer_story", "next_step"];
    assert.match(
      checkCoaching([point("next_step"), point("confirmed_pain")], open)[0]!,
      /2 coaching point\(s\) must be about/,
    );
    // One thing open: one of the two points must be about it.
    assert.deepEqual(checkCoaching([point("next_step"), point("confirmed_pain")], ["next_step"]), []);
    assert.equal(checkCoaching([point("questions"), point("confirmed_pain")], ["next_step"]).length, 1);
    // Nothing open: any two different focuses will do.
    assert.deepEqual(checkCoaching([point("questions"), point("confirmed_pain")], []), []);
  });
});

describe("buildScorecard", () => {
  it("builds the scorecard for the strong call", () => {
    const result = buildScorecard(strongCall, strongCallJudgments, twoCoachingPoints);
    assert.equal(result.ok, true);
    if (!result.ok) return;
    const card = result.scorecard;
    assert.equal(card.callId, "CALL-1001");
    assert.equal(card.rep, "Dana Whitlock");
    assert.equal(card.account, "Northgate Ledger");
    assert.deepEqual([card.total, card.max, card.percent, card.band], [14, 14, 100, "strong"]);
    assert.equal(card.criteria.length, 6);
    assert.equal(card.measures.repQuestions, 8);
    assert.deepEqual(card.measures.flags, []);
    assert.equal(card.coachingPoints.length, 2);
  });
  it("collects judgment and coaching problems together", () => {
    const judgments = withJudgment(strongCallJudgments, {
      criterionId: "next_step",
      evidenceQuote: "We agreed to meet again soon.",
    });
    const result = buildScorecard(strongCall, judgments, [twoCoachingPoints[0]!]);
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.problems.length, 2);
    assert.match(result.problems[0]!, /next_step/);
    assert.match(result.problems[1]!, /exactly 2/);
  });
  it("makes coaching follow the scores that were submitted", () => {
    const judgments = withJudgment(
      withJudgment(strongCallJudgments, { criterionId: "customer_story", evidenceQuote: "", score: "not_met" }),
      { criterionId: "decision_process", evidenceQuote: "", score: "not_met" },
    );
    const result = buildScorecard(strongCall, judgments, twoCoachingPoints);
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.deepEqual(result.openFocuses, ["customer_story", "decision_process"]);
    assert.match(result.problems[0]!, /customer_story, decision_process/);
  });
  it("stores the coaching focus in its canonical form", () => {
    const points = twoCoachingPoints.map((coaching, index) =>
      index === 0 ? { ...coaching, focus: " Quantified_Impact " } : coaching,
    );
    const result = buildScorecard(strongCall, strongCallJudgments, points);
    assert.equal(result.ok && result.scorecard.coachingPoints[0]!.focus, "quantified_impact");
  });
  it("refuses a call that cannot be graded", () => {
    for (const id of ["CALL-1005", "CALL-1006"]) {
      const transcript = CALLS.find((candidate) => candidate.id === id)!;
      const result = buildScorecard(transcript, strongCallJudgments, twoCoachingPoints);
      assert.equal(result.ok, false, id);
      if (!result.ok) assert.match(result.problems[0]!, /cannot be graded/);
    }
  });
});

describe("gradingSchema", () => {
  const grading = { callId: "CALL-1001", judgments: strongCallJudgments, coachingPoints: twoCoachingPoints };
  it("accepts the reference grading", () => {
    assert.equal(gradingSchema.safeParse(grading).success, true);
  });
  it("rejects blank or overlong reasoning and a blank call id", () => {
    const withReasoning = (reasoning: string) => ({
      ...grading,
      judgments: withJudgment(strongCallJudgments, { criterionId: "next_step", reasoning }),
    });
    assert.equal(gradingSchema.safeParse(withReasoning(" ")).success, false);
    assert.equal(gradingSchema.safeParse(withReasoning("x".repeat(301))).success, false);
    assert.equal(gradingSchema.safeParse({ ...grading, callId: "  " }).success, false);
  });
});

describe("approvalPrompt", () => {
  it("without a verified scorecard: says what is missing, then the total, every score and both coaching points", () => {
    const prompt = approvalPrompt({
      callId: "CALL-1001",
      judgments: withJudgment(strongCallJudgments, { criterionId: "next_step", score: "partly" }),
      coachingPoints: twoCoachingPoints,
    });
    const lines = prompt.split("\n");
    assert.equal(lines[0], "Save this scorecard for CALL-1001 to the CRM?");
    assert.equal(
      lines[1],
      "Rep, account and measures could not be loaded for this prompt. Open CALL-1001 to check them before approving.",
    );
    assert.equal(lines[2], "Total: 12.5/14 points (89%, strong).");
    assert.equal(lines.filter((line) => line.startsWith("- ")).length, RUBRIC.length + 2);
    assert.ok(lines.includes(`- Agreed a next step with a date: partly. "${strongCallJudgments[5]!.evidenceQuote}"`));
    assert.ok(lines.includes(`- quantified_impact: ${twoCoachingPoints[0]!.advice}`));
  });
  it("names the call, rep and account and lists the measure flags from the verified scorecard", () => {
    const judgments = strongCallJudgments;
    const built = buildScorecard(strongCall, judgments, twoCoachingPoints);
    assert.ok(built.ok);
    const scorecard = built.scorecard;
    const prompt = approvalPrompt({ callId: " call-1001 ", judgments, coachingPoints: twoCoachingPoints }, scorecard);
    const lines = prompt.split("\n");
    assert.equal(lines[0], "Save this scorecard for CALL-1001 to the CRM?");
    assert.equal(
      lines[1],
      `CALL-1001: ${strongCall.title} (${strongCall.date}), rep ${strongCall.rep}, account ${strongCall.account.name}.`,
    );
    assert.equal(
      lines[2],
      `Total: ${scorecard.total}/${scorecard.max} points (${scorecard.percent}%, ${scorecard.band}).`,
    );
    assert.equal(lines.filter((line) => line.startsWith("- ")).length, RUBRIC.length + 2);
    assert.ok(lines.some((line) => /^Measures: the rep spoke [\d.]+% of the words, asked \d+ questions, longest monologue \d+ words\.$/.test(line)));
    assert.ok(lines.includes("Measure flags: none."));
    assert.doesNotMatch(prompt, /could not be loaded/);
  });
  it("lists every measure flag the scorecard carries", () => {
    const built = buildScorecard(strongCall, strongCallJudgments, twoCoachingPoints);
    assert.ok(built.ok);
    const flagged = {
      ...built.scorecard,
      measures: {
        ...built.scorecard.measures,
        flags: [
          { measure: "talk_share" as const, message: "The rep spoke 70% of the words (target: 60% or less)." },
          { measure: "questions" as const, message: "The rep asked 2 questions (target: 5 or more)." },
        ],
      },
    };
    const prompt = approvalPrompt(
      { callId: "CALL-1001", judgments: strongCallJudgments, coachingPoints: twoCoachingPoints },
      flagged,
    );
    assert.ok(prompt.split("\n").includes("Measure flags:"));
    assert.ok(prompt.includes("- The rep spoke 70% of the words (target: 60% or less)."));
    assert.ok(prompt.includes("- The rep asked 2 questions (target: 5 or more)."));
  });
});

describe("containsDate: a word ending in s after a date", () => {
  it("keeps real dated next steps", () => {
    for (const text of ["we sign on 3/12 unless legal objects", "send the contract by March 12 as agreed", "kickoff on March 12 assuming budget clears"]) {
      assert.equal(containsDate(text), true, text);
    }
  });
  it("still treats counted nouns as counts", () => {
    for (const text of ["by 9/10 deploys we saw it", "May 10 engineers joined", "about 2/3 of the team"]) {
      assert.equal(containsDate(text), false, text);
    }
  });
});
