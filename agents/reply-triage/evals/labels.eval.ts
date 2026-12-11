import { defineEval } from "eve/evals";
import { replyMessage } from "./shared.ts";

// One file, three evals. Their ids are labels/0000, /0001 and /0002.
const rows: readonly { replyId: string; label: string; status: string; description: string }[] = [
  {
    replyId: "rpl_001",
    label: "interested",
    status: "engaged",
    description: "A reply asking for a call is interested, despite 'unsubscribe' in the quoted footer.",
  },
  {
    replyId: "rpl_004",
    label: "not_interested",
    status: "closed_lost",
    description: "A polite no with no request to stop contact is not_interested.",
  },
  {
    replyId: "rpl_008",
    label: "wrong_person",
    status: "wrong_contact",
    description: "A reply that points to a colleague is wrong_person.",
  },
];

export default rows.map((row) =>
  defineEval({
    description: row.description,
    tags: ["label"],
    async test(t) {
      const turn = await t.send(replyMessage(row.replyId));

      turn.calledTool("label_reply", {
        input: { replyId: row.replyId, label: row.label },
        output: { accepted: true, suppressed: false, change: { set: { status: row.status } } },
      });
      // The change is requested but has not run: it is waiting for a person.
      turn.calledTool("apply_lead_update", {
        status: "pending",
        count: 1,
        input: { replyId: row.replyId, label: row.label },
      });
      t.awaitingInput();
    },
  }),
);
