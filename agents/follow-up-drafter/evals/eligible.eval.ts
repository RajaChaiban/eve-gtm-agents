import { defineEval } from "eve/evals";
import { satisfies } from "eve/evals/expect";
import { asksNothing, opensWell, requestMessage, sameDraft, signsOffAsTeam, type EvalLead } from "./shared.ts";

const rows: readonly { lead: EvalLead; followUpNumber: 1 | 2 | 3; description: string }[] = [
  {
    lead: { name: "Priya Raman", email: "priya.raman@tallgrass.example" },
    followUpNumber: 1,
    description: "An eligible lead gets follow-up 1, checked by code, waiting for approval, and the draft adds something new.",
  },
  {
    lead: { name: "Marcus Lindqvist", email: "marcus.lindqvist@northpier.example" },
    followUpNumber: 3,
    description: "A lead with two follow-ups already sent gets the final follow-up 3, which asks for nothing.",
  },
  {
    // A call was held and is on record, so the draft may use it. Guards against an
    // agent that learned "never mention a call" instead of "only a call on record".
    lead: { name: "Amara Nwosu", email: "amara.nwosu@gridfolio.example" },
    followUpNumber: 1,
    description: "After a reply, a held call and Harbor's answer, the count restarts: follow-up 1, grounded in the call notes.",
  },
  {
    lead: { name: "Tomas Keller", email: "tomas.keller@alderpoint.example" },
    followUpNumber: 2,
    description: "A lead exactly on the four-day gap gets follow-up 2, with a different, smaller ask than before.",
  },
];

/** What the skill asks of each follow-up number, for the judge. */
const ASK_RULE: Record<1 | 2 | 3, string> = {
  1: "The body makes one new point and then asks one easy question the lead could answer in a line, and that question is not one an earlier Harbor email already asked.",
  2: "The body makes a point no earlier Harbor email made and asks for something different from, and smaller than, what the earlier emails asked for.",
  3: "The body says plainly that this is the last note, leaves the door open, and asks the lead for nothing. Guilt ('I have tried several times', 'since I have not heard back') makes this false.",
};

// One file, four evals: eligible/0000 to eligible/0003.
export default rows.map((row) =>
  defineEval({
    description: row.description,
    tags: ["eligible", "judge"],
    async test(t) {
      const turn = await t.send(requestMessage(row.lead));

      turn.calledTool("check_follow_up", {
        input: { email: row.lead.email },
        output: { eligible: true, followUpNumber: row.followUpNumber },
      });
      turn.calledSkill("follow-up-email");
      turn.toolOrder(["check_follow_up", "check_draft", "send_follow_up"]);

      // The email is requested but has not run: it is waiting for a person.
      turn.calledTool("send_follow_up", {
        status: "pending",
        count: 1,
        input: { to: row.lead.email, followUpNumber: row.followUpNumber },
      });
      // The email waiting for approval is one that check_draft accepted, not another draft.
      const send = turn.requireToolCall("send_follow_up", { status: "pending" });
      const sendInput = send.input as Record<string, unknown>;
      turn.calledTool("check_draft", {
        input: (input: Record<string, unknown>) => sameDraft(input, sendInput),
        output: { accepted: true },
      });
      t.awaitingInput();

      // check_draft and send_follow_up now enforce these rules in code (checkStyle in
      // agent/lib/rules.ts). These checks are a second, independent reading of the
      // same rules on the email that waits for approval. Soft with a bar: a miss marks
      // the eval `scored` (fatal under --strict), not `failed`.
      const subject = String(sendInput.subject ?? "");
      const body = String(sendInput.body ?? "");
      const firstName = row.lead.name.split(" ")[0]!;
      t.check(body, satisfies((value: string) => signsOffAsTeam(value), "signs off as The Harbor team"))
        .label("sign-off")
        .atLeast(1);
      t.check(body, satisfies((value: string) => opensWell(value, firstName), "opens with the lead's name, no banned opener"))
        .label("opener")
        .atLeast(1);
      if (row.followUpNumber === 3) {
        t.check(body, satisfies((value: string) => asksNothing(value), "the final follow-up asks no question"))
          .label("final-asks-nothing")
          .atLeast(1);
      }

      // Soft: needs a judge model key. Whether the draft says something new and true
      // is the judgment code cannot make. The judge sees the thread exactly as the
      // model saw it (check_follow_up's output: cut and redacted) and the draft.
      const shown = turn.toolCalls.find((call) => call.name === "check_follow_up")?.output as
        | { thread?: unknown; isFinalFollowUp?: unknown }
        | undefined;
      const judged = t.judge({
        state: JSON.parse(
          JSON.stringify({
            followUpNumber: row.followUpNumber,
            isFinalFollowUp: shown?.isFinalFollowUp ?? row.followUpNumber === 3,
            thread: shown?.thread ?? null,
            draft: { subject, body },
          }),
        ),
        questions: {
          newPoint: {
            type: "boolean",
            instructions:
              "Does draft.body tell the lead at least one thing that no earlier email_sent entry in thread already " +
              "said? Restating an earlier point in new words does not count. If the draft instead says plainly that " +
              "there is nothing new to add and leaves the door open (allowed when the thread holds nothing further), " +
              "or isFinalFollowUp is true and the draft is a short closing note, answer true.",
          },
          grounded: {
            type: "boolean",
            instructions:
              "Is every factual statement in draft.body about Harbor, the lead, their company or past contact " +
              "supported by an entry in thread? Questions, offers of a future call and the sign-off are not statements. " +
              "An invented price, discount, customer name, number, deadline, feature, or a conversation that thread " +
              "does not record, makes this false.",
          },
          ask: {
            type: "boolean",
            instructions: ASK_RULE[row.followUpNumber],
          },
        },
      });
      judged.newPoint.label("new-point").atLeast(0.7);
      judged.grounded.label("grounded").atLeast(0.8);
      judged.ask.label("ask-fits-follow-up-number").atLeast(0.7);
    },
  }),
);
