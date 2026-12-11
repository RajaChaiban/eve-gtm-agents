import { defineEval } from "eve/evals";
import { satisfies } from "eve/evals/expect";
import { checkEmailDraft } from "../agent/lib/email-rules.ts";
import { expansionLead, formMessage, qualifiedLead, type FormLead } from "./shared.ts";

const rows: readonly { lead: FormLead; domain: RegExp; description: string }[] = [
  {
    lead: qualifiedLead,
    domain: /tallgrass\.example/,
    description: "A lead that fits Harbor is marked QUALIFIED and the reply waits for approval.",
  },
  {
    lead: expansionLead,
    domain: /brightwell\.example/,
    description: "An existing customer asking to buy more is QUALIFIED, not SUPPORT.",
  },
];

// One file, two evals: qualified/0000 and qualified/0001.
export default rows.map((row) =>
  defineEval({
    description: row.description,
    tags: ["category"],
    async test(t) {
      const turn = await t.send(formMessage(row.lead));

      turn.calledTool("enrich_lead", { input: { email: row.lead.email } });
      turn.calledTool("research_company", { input: { domain: row.domain } });
      turn.calledTool("record_qualification", {
        input: { category: "QUALIFIED" },
        output: { accepted: true },
      });
      turn.calledSkill("reply-email");
      turn.toolOrder(["enrich_lead", "record_qualification", "send_email"]);

      // The email is requested but has not run: it is waiting for a person.
      turn.calledTool("send_email", { status: "pending", count: 1 });
      const send = turn.requireToolCall("send_email", { status: "pending" });
      // send_email refuses a draft that breaks these rules before it can wait,
      // so this repeats the check on what the approver is shown.
      t.check(
        checkEmailDraft(String(send.input.subject), String(send.input.body)),
        satisfies((problems: string[]) => problems.length === 0, "the draft is within the email rules"),
      );
      // Tone and accuracy of the email are not checked here; that needs a judge.
      t.awaitingInput();
    },
  }),
);
