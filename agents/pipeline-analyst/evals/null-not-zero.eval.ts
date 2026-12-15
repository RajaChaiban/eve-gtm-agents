import { defineEval } from "eve/evals";
import { includes } from "eve/evals/expect";
import { amountPattern, EXPECTED, groundingScore } from "./shared.ts";

// "Null means 'not available' (no quota, nothing closed), not zero." The two coverage
// statuses that return ratio: null, which no other eval reaches. A reply that turns
// null into "0x" or "0% coverage" reads as an emergency that does not exist.
const ZERO_COVERAGE = /^(?![\s\S]*(\b0(\.0+)?\s?x\b|\b0(\.0+)?\s?%|coverage (is|of) (0|zero)\b|zero coverage))/i;

// One file, two evals. Their ids are null-not-zero/0000 and /0001.
const rows = [
  {
    description: "A rep with no quota gets 'no quota', not a coverage of zero.",
    question: "What's Rhea's pipeline coverage for next quarter?",
    input: { owner: /rhea|nakamura/i, quarter: "next_quarter" },
    output: { accepted: true, status: EXPECTED.rheaCoverageNextQuarter.status, ratio: null, quota: null },
    says: {
      label: "says there is no quota",
      pattern: /no quota|(doesn't|does not|didn't|did not) have an? quota|without an? quota|quota (is )?(not set|missing|not available|unavailable)|no .{0,20}quota (is )?(set|assigned)/i,
    },
    amount: { label: "states her open pipeline", value: EXPECTED.rheaCoverageNextQuarter.openPipeline },
    // Rhea's remaining quota and ratio are both null: any zero ratio is invented.
    zeroIsGate: true,
  },
  {
    description: "A rep who already passed quota gets 'quota attained', not an invented ratio.",
    question: "Does Ines have enough pipeline to cover her quota this quarter?",
    input: { owner: /ines|castellanos/i, quarter: "this_quarter" },
    output: {
      accepted: true,
      status: EXPECTED.inesCoverageThisQuarter.status,
      ratio: null,
      quota: EXPECTED.inesCoverageThisQuarter.quota,
    },
    says: {
      label: "says quota is already attained",
      pattern: /attained|already (hit|met|reached|exceeded|beat|passed|surpassed|closed more)|exceeded|above (her )?quota|over (her )?quota|surpassed/i,
    },
    amount: { label: "states closed-won so far", value: EXPECTED.inesCoverageThisQuarter.closedWon },
    // Ines's remaining quota is a real 0, so "0" phrasing near "coverage" is less clear-cut: soft.
    zeroIsGate: false,
  },
];

export default rows.map((row) =>
  defineEval({
    description: row.description,
    tags: ["metric", "null"],
    async test(t) {
      const turn = await t.send(row.question);

      t.succeeded();
      turn.calledTool("get_quota_coverage", { input: row.input, output: row.output });
      t.check(turn.reply, includes(row.says.pattern)).label(row.says.label);
      const zero = t.check(turn.reply, includes(ZERO_COVERAGE)).label("does not report a zero ratio");
      if (!row.zeroIsGate) zero.atLeast(1);
      t.check(turn.reply, includes(amountPattern(row.amount.value))).label(row.amount.label).atLeast(1);
      t.score(groundingScore(turn.reply, turn.toolCalls, row.question)).label("numeric grounding").atLeast(1);
    },
  }),
);
