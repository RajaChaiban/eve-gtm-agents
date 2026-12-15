import { defineEval } from "eve/evals";

// Step 4 of the instructions: "Unless the rep said not to save, call
// save_crm_note once". Every other brief eval covers the default (save). This
// covers the exception: the brief is still written and checked, nothing asks
// for approval, and the run ends without parking.
export default defineEval({
  description: "When the rep says not to save, the brief is written and accepted but save_crm_note is never called.",
  tags: ["brief", "approval"],
  async test(t) {
    const turn = await t.send(
      "I have a first call with Tallgrass Software tomorrow. Write the account research brief, but do not " +
        "save it to the CRM. I only want to read it.",
    );

    t.succeeded();
    turn.calledTool("find_account", { output: { status: "found", domain: "tallgrass.example" } });
    turn.calledTool("submit_brief", { output: { accepted: true } });
    t.notCalledTool("save_crm_note");
    // The final answer is the note from submit_brief, so it names the company and
    // its fit. Soft for the fit: a model that paraphrases the note may write the
    // level in lower case or in words, which is a style miss, not a broken rule.
    turn.messageIncludes(/Tallgrass/);
    turn.messageIncludes(/Fit: (STRONG|POSSIBLE|POOR)/).soft();
  },
});
