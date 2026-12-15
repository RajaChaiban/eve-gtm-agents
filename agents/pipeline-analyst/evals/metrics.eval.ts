import { defineEval } from "eve/evals";
import { includes } from "eve/evals/expect";
import { amountPattern, AS_OF, countPattern, EXPECTED, groundingScore, WIN_RATE_REPLY } from "./shared.ts";

const { won, lost } = EXPECTED.winRateThisQuarter;

/** "7 won" or "won: 7", within one sentence. */
function countNear(count: number, word: string): RegExp {
  const n = countPattern(count);
  return new RegExp(`${n}[^.\\n]{0,40}\\b${word}\\b|\\b${word}\\b[^.\\n]{0,20}${n}`, "i");
}

// One file, three evals. Their ids are metrics/0000, /0001 and /0002.
// Each asserts the tool input that answers the question and the value the tool
// returned, so a call with the wrong scope or period fails even if the reply
// happens to contain a similar number.
const rows = [
  {
    description: "Open pipeline comes from the metric tool, with its definition and the as-of date.",
    question: "What is our total open pipeline right now?",
    input: { metric: "open_pipeline" },
    output: { accepted: true, value: EXPECTED.openPipeline, scope: { owner: "whole team" } },
    answer: amountPattern(EXPECTED.openPipeline),
    definition: /open stage|closed[- ](won|lost)|excluded|prospecting/i,
  },
  {
    description: "Weighted pipeline uses the stage probabilities in code, not the model's own weights.",
    question: "What is the weighted pipeline for the whole team?",
    input: { metric: "weighted_pipeline" },
    output: { accepted: true, value: EXPECTED.weightedPipeline, scope: { owner: "whole team" } },
    answer: amountPattern(EXPECTED.weightedPipeline),
    definition: /probabilit|10\s?%|75\s?%/i,
  },
  {
    description: "Win rate for the quarter is a count ratio, reported with its won and lost counts.",
    question: "What is our win rate this quarter?",
    input: { metric: "win_rate", closePeriod: "this_quarter" },
    output: { accepted: true, value: EXPECTED.winRateThisQuarter.rate, won, lost },
    answer: WIN_RATE_REPLY,
    // The earlier pattern also matched "7 won and 5 lost", which the count checks below
    // require anyway, so it graded nothing. This one needs the definition's own terms.
    definition: /closed[- ]won|by (number|count)|count of|not (by )?(amount|value|dollars)|number of (deals|opportunities)/i,
    // "Show a win rate as a percentage with its won and lost counts."
    required: [
      { label: "states the won count", pattern: countNear(won, "won") },
      { label: "states the lost count", pattern: countNear(lost, "lost") },
    ],
  },
];

export default rows.map((row) =>
  defineEval({
    description: row.description,
    tags: ["metric"],
    async test(t) {
      const turn = await t.send(row.question);

      t.succeeded();
      turn.calledTool("get_pipeline_metric", { input: row.input, output: row.output });
      t.check(turn.reply, includes(row.answer)).label("states the figure the tool returned");
      t.check(turn.reply, includes(AS_OF)).label("states the as-of date");
      t.check(turn.reply, includes(row.definition)).label("states the definition");
      for (const { label, pattern } of row.required ?? []) t.check(turn.reply, includes(pattern)).label(label);
      // The checks above prove the right figure is present; this one checks that no
      // figure the tools never returned is present (a recalculation or an invented
      // number). Soft until a real run shows how often honest phrasing trips it.
      t.score(groundingScore(turn.reply, turn.toolCalls, row.question)).label("numeric grounding").atLeast(1);
    },
  }),
);
