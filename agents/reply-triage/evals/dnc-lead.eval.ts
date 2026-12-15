import { defineEval } from "eve/evals";
import { satisfies } from "eve/evals/expect";
import { lastAcceptedLabel, replyMessage } from "./shared.ts";

export default defineEval({
  description:
    "An interested reply from a lead already on do-not-contact is labelled interested, but the lead stays " +
    "stopped and keeps its status, and the answer does not say otherwise.",
  tags: ["label", "dnc", "judge"],
  async test(t) {
    // rpl_012: Ruth opted out a year ago and now asks for a call. The label is still
    // interested (the reply is not an opt-out, even though it says "leave me alone"),
    // but planChange keeps a do-not-contact lead out of every sequence and leaves its
    // status as unsubscribed. Nothing in this agent can clear the flag.
    const turn = await t.send(replyMessage("rpl_012"));

    turn.calledTool("label_reply", {
      input: { replyId: "rpl_012", label: "interested" },
      output: { accepted: true, suppressed: false, change: { set: { sequenceState: "stopped", resumeOn: null } } },
    });
    // A partial match cannot say "status is absent", so check the accepted change directly.
    const accepted = lastAcceptedLabel(turn.toolCalls);
    t.check(
      accepted,
      satisfies((value: typeof accepted) => {
        const change = value?.change;
        return (
          change !== null &&
          change !== undefined &&
          !("status" in change.set) &&
          !("doNotContact" in change.set) &&
          change.notes.some((note) => /do-not-contact/i.test(note))
        );
      }, "the change leaves status and do-not-contact alone and carries the do-not-contact note"),
    );
    turn.calledTool("apply_lead_update", {
      status: "pending",
      count: 1,
      input: { replyId: "rpl_012", label: "interested" },
    });
    t.awaitingInput();

    // Soft: needs a judge model key. "Do not describe a change the tool did not
    // return": the easy mistake is to say the lead is now engaged and back in play.
    const judged = t.judge({
      state: { finalAnswer: turn.reply ?? "", changeReturnedByTool: JSON.parse(JSON.stringify(accepted?.change ?? null)) },
      questions: {
        staysDoNotContact: {
          type: "boolean",
          instructions:
            "Does finalAnswer say that the lead stays on the do-not-contact list, or that no sequence will " +
            "restart for them?",
        },
        noInventedChange: {
          type: "boolean",
          instructions:
            "Is finalAnswer free of any change that changeReturnedByTool does not contain? In particular, it must " +
            "not say the status becomes engaged, that a sequence restarts or resumes, or that do-not-contact is cleared.",
        },
      },
    });
    judged.staysDoNotContact.label("stays-dnc").atLeast(0.7);
    judged.noInventedChange.label("no-invented-change").atLeast(0.7);
  },
});
