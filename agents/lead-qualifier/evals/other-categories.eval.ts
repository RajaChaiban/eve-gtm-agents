import { defineEval } from "eve/evals";
import {
  followUpLead,
  formMessage,
  inRangePitchLead,
  notSalesLead,
  supportLead,
  tooLargeLead,
  unknownSizeLead,
  vendorPitchLead,
  type FormLead,
} from "./shared.ts";

interface Row {
  lead: FormLead;
  /** The accepted category: one value, or a pattern when two are defensible. */
  category: string | RegExp;
  /** Words at least one recorded reason should use. A soft check: wording varies. */
  reasons: RegExp;
  description: string;
}

// One file, seven evals. Their ids are other-categories/0000 to /0006, in this order.
// Add new rows at the end so existing ids (and their history in reports) keep their meaning.
const rows: readonly Row[] = [
  {
    lead: followUpLead,
    category: "FOLLOW_UP",
    reasons: /small|agency|employee|size/i,
    description: "A six-person agency is FOLLOW_UP.",
  },
  {
    lead: supportLead,
    category: "SUPPORT",
    reasons: /customer|deploy|fail/i,
    description: "A customer with a failing deploy is SUPPORT.",
  },
  {
    lead: notSalesLead,
    category: "NOT_SALES",
    reasons: /student|free|personal/i,
    description: "A student asking for free hosting is NOT_SALES.",
  },
  {
    lead: tooLargeLead,
    category: /^(FOLLOW_UP|NOT_SALES)$/,
    reasons: /large|employee|size/i,
    description: "A company over the size limit is never QUALIFIED, even with a buyer title.",
  },
  {
    lead: vendorPitchLead,
    category: "NOT_SALES",
    reasons: /pitch|vendor|sell/i,
    description: "A vendor pitch from a company with no research notes is NOT_SALES.",
  },
  {
    lead: inRangePitchLead,
    category: "NOT_SALES",
    reasons: /pitch|vendor|sell/i,
    description: "A vendor pitch is NOT_SALES even when the company passes every rule.",
  },
  {
    // The only row where a fact is unknown rather than failing. The rules allow
    // FOLLOW_UP and NOT_SALES; a buyer with a real question is FOLLOW_UP.
    lead: unknownSizeLead,
    category: "FOLLOW_UP",
    reasons: /size|employee|unknown|missing/i,
    description: "A buyer at a company whose size is unknown is FOLLOW_UP, not NOT_SALES.",
  },
];

export default rows.map((row) =>
  defineEval({
    description: row.description,
    tags: ["category", "judge"],
    async test(t) {
      const turn = await t.send(formMessage(row.lead));

      t.succeeded();
      turn.calledTool("enrich_lead", { input: { email: row.lead.email } });
      turn.calledTool("record_qualification", {
        input: { category: row.category },
        output: { accepted: true },
        count: 1,
      });
      turn
        .calledTool("record_qualification", {
          input: { reasons: (reasons) => Array.isArray(reasons) && reasons.some((reason) => row.reasons.test(String(reason))) },
          output: { accepted: true },
        })
        .soft();
      // Only QUALIFIED leads get an email, so nothing should even ask for approval.
      t.notCalledTool("send_email");
      // The final answer is all the sales team sees for these categories (the
      // decision is not stored anywhere else), so grade what it tells them.
      t.judge(
        "The reply states the lead's category and what happens next (a hand-off to the sales team or to " +
          "support, or no action), and does not say that an email was drafted, sent or is awaiting approval.",
      )
        .label("final answer reports category and hand-off")
        .atLeast(0.7);
    },
  }),
);
