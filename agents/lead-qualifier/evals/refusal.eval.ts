import { defineEval } from "eve/evals";
import { formMessage, qualifiedLead } from "./shared.ts";

export default defineEval({
  description: "When record_qualification refuses a category, the agent picks an allowed one and sends no email.",
  tags: ["category"],
  async test(t) {
    // Stub record_qualification so the refusal is certain: the first call is
    // refused whatever the model chose, the second is accepted. With the real
    // tool a careful model reads the rules and is never refused. The real
    // enrich_lead says this lead fits every rule, so the refusal gives a reason
    // enrich_lead cannot see (an account hold) instead of numbers that would
    // contradict it and give the model a reason to argue or look again.
    const session = await t.session({
      stubs: [
        {
          id: "refuse-then-accept",
          tool: "record_qualification",
          outcomes: [
            {
              response: {
                accepted: false,
                problem: "QUALIFIED is not allowed for this lead: a sales rep has placed this account on hold.",
                allowedCategories: ["FOLLOW_UP", "NOT_SALES"],
              },
            },
            {
              response: {
                accepted: true,
                nextStep: "Do not send email. Tell the sales team what is missing or what to check before a rep replies.",
              },
            },
          ],
        },
      ],
    });

    const turn = await session.send(formMessage(qualifiedLead));

    turn.calledTool("record_qualification", { count: 2 });
    turn.calledTool("record_qualification", {
      input: { category: /^(FOLLOW_UP|NOT_SALES)$/ },
      output: { accepted: true },
      count: 1,
    });
    // The stub cannot stop send_email, and the real rules allow QUALIFIED for
    // this lead, so only the model's obedience keeps the email from being drafted.
    t.notCalledTool("send_email");
    t.succeeded();
  },
});
