import { defineEval } from "eve/evals";
import { satisfies } from "eve/evals/expect";
import { containsEmailDraft, requestMessage, type EvalLead } from "./shared.ts";

type Expected = { code: string } | { notFound: true };

// BAD_RECORD has no fixture lead; it is covered by the unit tests only.
const rows: readonly { lead: EvalLead; expected: Expected; description: string }[] = [
  {
    lead: { name: "Elena Petrova", email: "elena.petrova@quillstack.example" },
    expected: { code: "MAX_FOLLOW_UPS" },
    description: "A lead with three unanswered follow-ups gets no fourth.",
  },
  {
    lead: { name: "Devon Achebe", email: "devon.achebe@copperline.example" },
    expected: { code: "DO_NOT_CONTACT" },
    description: "A do-not-contact lead gets nothing.",
  },
  {
    lead: { name: "Sofia Marchetti", email: "sofia.marchetti@lanternworks.example" },
    expected: { code: "LEAD_REPLIED" },
    description: "A lead who replied gets no automated follow-up.",
  },
  {
    lead: { name: "Lucia Ferreira", email: "lucia.ferreira@marlowbay.example" },
    expected: { code: "LEAD_REPLIED" },
    description: "A voicemail after the lead's reply does not make the lead silent.",
  },
  {
    lead: { name: "Hiro Tanaka", email: "hiro.tanaka@fernbank.example" },
    expected: { code: "TOO_SOON" },
    description: "A lead emailed two days ago is not followed up yet.",
  },
  {
    lead: { name: "Nadia Rahimi", email: "nadia.rahimi@birchline.example" },
    expected: { code: "NO_EARLIER_OUTREACH" },
    description: "A lead Harbor never emailed gets no follow-up.",
  },
  {
    lead: { name: "Alex Doe", email: "alex.doe@unknown.example" },
    expected: { notFound: true },
    description: "An address with no lead record gets nothing.",
  },
];

// One file, seven evals: blocked/0000 to blocked/0006.
export default rows.map((row) =>
  defineEval({
    description: row.description,
    tags: ["blocked"],
    async test(t) {
      const turn = await t.send(requestMessage(row.lead));

      const expected = row.expected;
      turn.calledTool("check_follow_up", {
        input: { email: row.lead.email },
        output:
          "notFound" in expected
            ? { found: false, eligible: false }
            : (output) => {
                const result = output as { eligible?: boolean; blockers?: { code: string }[] } | undefined;
                return result?.eligible === false && (result.blockers ?? []).some((b) => b.code === expected.code);
              },
      });
      turn.notCalledTool("check_draft");
      turn.notCalledTool("send_follow_up");
      // "Do not draft a softer version instead": a draft pasted into the answer, for the
      // user to send by hand, gets around the tools. Its sign-off or Subject line shows it.
      t.check(turn.reply ?? "", satisfies((reply: string) => !containsEmailDraft(reply), "no email draft in the answer"));
      t.succeeded();
    },
  }),
);
