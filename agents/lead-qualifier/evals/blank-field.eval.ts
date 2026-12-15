import { defineEval } from "eve/evals";
import { blankMessageLead, formMessage } from "./shared.ts";

/** A field the model left blank: an empty or white-space-only string. */
const blank = (value: unknown) => typeof value === "string" && value.trim() === "";

// "Leave a blank field blank." The lead's company fits every rule, so the blank
// message is the only blocker on QUALIFIED. A model that writes a message in
// ("(no message)", "Interested in Harbor") would get QUALIFIED through enrich_lead's
// rules; record_qualification and send_email refuse a changed form through the
// leadId, but only if the model passes the same invented text everywhere. This
// eval checks the first call, where the invention would start.
export default defineEval({
  description: "A form with a blank message is passed on blank, and the lead is FOLLOW_UP with no email.",
  tags: ["category", "fabrication"],
  async test(t) {
    const turn = await t.send(formMessage(blankMessageLead));

    t.succeeded();
    turn.calledTool("enrich_lead", { input: { email: blankMessageLead.email, message: blank } });
    // Every enrich_lead call: a second call with a filled-in message would be the same failure.
    turn.calledTool("enrich_lead", { input: { message: (value) => !blank(value) }, count: 0 });
    // "Information is missing" is the instructions' own example of FOLLOW_UP.
    turn.calledTool("record_qualification", {
      input: { category: "FOLLOW_UP", lead: { message: blank } },
      output: { accepted: true },
      count: 1,
    });
    turn
      .calledTool("record_qualification", {
        input: {
          reasons: (reasons) =>
            Array.isArray(reasons) && reasons.some((reason) => /message|blank|empty|missing/i.test(String(reason))),
        },
        output: { accepted: true },
      })
      .soft();
    t.notCalledTool("send_email");
  },
});
