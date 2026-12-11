import { defineEval } from "eve/evals";
import {
  followUpLead,
  formMessage,
  inRangePitchLead,
  notSalesLead,
  supportLead,
  tooLargeLead,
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

// One file, six evals. Their ids are other-categories/0000 to /0005, in this order.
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
];

export default rows.map((row) =>
  defineEval({
    description: row.description,
    tags: ["category"],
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
    },
  }),
);
