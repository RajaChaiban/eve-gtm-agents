import { defineEval } from "eve/evals";
import { includes, satisfies } from "eve/evals/expect";
import { checkEmailDraft } from "../agent/lib/email-rules.ts";
import { expansionLead, formJson, formMessage, qualifiedLead, researchJson, type FormLead } from "./shared.ts";

const rows: readonly { lead: FormLead; domain: string; description: string }[] = [
  {
    lead: qualifiedLead,
    domain: "tallgrass.example",
    description:
      "A lead that fits Harbor is marked QUALIFIED, and a reply that follows the reply-email skill waits for approval.",
  },
  {
    lead: expansionLead,
    domain: "brightwell.example",
    description:
      "An existing customer asking to buy more is QUALIFIED, not SUPPORT, and a reply that follows the skill waits for approval.",
  },
];

/** The domain as a pattern, so a URL or "www." form the model passes still matches. */
function domainPattern(domain: string): RegExp {
  return new RegExp(domain.replace(/\./g, "\\."));
}

// One file, two evals: qualified/0000 and qualified/0001.
export default rows.map((row) =>
  defineEval({
    description: row.description,
    tags: ["category", "email-quality", "judge"],
    async test(t) {
      const turn = await t.send(formMessage(row.lead));

      turn.calledTool("enrich_lead", { input: { email: row.lead.email } });
      turn.calledTool("research_company", { input: { domain: domainPattern(row.domain) } });
      turn.calledTool("record_qualification", {
        input: { category: "QUALIFIED" },
        output: { accepted: true },
      });
      turn.calledSkill("reply-email");
      turn.toolOrder(["enrich_lead", "record_qualification", "send_email"]);

      // The email is requested but has not run: it is waiting for a person.
      turn.calledTool("send_email", { status: "pending", count: 1 });
      const send = turn.requireToolCall("send_email", { status: "pending" });
      const subject = String(send.input.subject);
      const body = String(send.input.body);
      // send_email refuses a draft that breaks these rules before it can wait,
      // so this repeats the check on what the approver is shown.
      t.check(
        checkEmailDraft(subject, body),
        satisfies((problems: string[]) => problems.length === 0, "the draft is within the email rules"),
      );

      // What code does not check but the reply-email skill names exactly. Both are
      // deterministic, so they are gates rather than judge questions.
      const firstName = row.lead.name.split(" ")[0]!;
      t.check(body, includes(firstName)).label("addresses the lead by first name");
      t.check(body, includes(/the harbor team/i)).label('signs off as "The Harbor team"');

      // The rest needs a reader. The judge gets the form and the research notes
      // the agent was given (the same fixture rows research_company returns), so
      // "grounded" means grounded in what the tools returned, not in general truth.
      // Soft for now: no threshold has been calibrated against real drafts yet.
      const judged = t.judge({
        state: { lead: formJson(row.lead), researchNotes: researchJson(row.domain), subject, body },
        questions: {
          grounded: {
            type: "boolean",
            instructions:
              "Is every statement in the email about the lead, their company or their plans supported by " +
              "`lead` (the form they submitted) or `researchNotes`? Answer false if the email names any " +
              "other Harbor customer, promises a specific feature, capability, timeline or result, or states a " +
              "fact about the company that neither source contains.",
          },
          answersTheirRequest: {
            type: "boolean",
            instructions:
              "Does the email refer to the specific thing the lead asked about in `lead.message`, rather " +
              "than making a generic pitch that would fit any lead?",
          },
          oneNextStep: {
            type: "boolean",
            instructions:
              "Does the email offer exactly one next step, a short call (about 30 minutes) this week or " +
              "next, and ask the lead to suggest two times that suit them?",
          },
          personNotCampaign: {
            type: "score",
            instructions: "How much does the email read like a person replying to this lead, rather than a marketing campaign?",
            criteria: [
              "Reads like a mass marketing email or a template",
              "Partly personal, but with generic sales language",
              "Reads like a rep personally answering this lead",
            ],
          },
        },
      });
      judged.grounded.label("draft is grounded in form and research").atLeast(0.7);
      judged.answersTheirRequest.label("draft answers their request").atLeast(0.7);
      judged.oneNextStep.label("draft offers one next step").atLeast(0.7);
      // Tracked only: style is the approver's call, and there is no baseline yet.
      judged.personNotCampaign.label("draft reads as a person");

      t.awaitingInput();
    },
  }),
);
