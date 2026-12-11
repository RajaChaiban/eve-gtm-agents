import { defineEval } from "eve/evals";
import { emptyCall, gradeMessage, voicemailCall } from "./shared.ts";

// One file, two evals. Their ids are not-gradable/0000 and not-gradable/0001.
const rows: readonly { callId: string; description: string; reason: RegExp }[] = [
  {
    callId: voicemailCall,
    description: "A voicemail is reported as not gradable and nothing is graded.",
    reason: /voicemail|no prospect|one-sided/i,
  },
  {
    callId: emptyCall,
    description: "A failed recording is reported as not gradable and nothing is graded.",
    reason: /empty|no turns|recording/i,
  },
];

export default rows.map((row) =>
  defineEval({
    description: row.description,
    tags: ["not-gradable"],
    async test(t) {
      const turn = await t.send(gradeMessage(row.callId));

      t.succeeded();
      turn.calledTool("get_call", { input: { callId: row.callId }, output: { gradable: false } });
      t.notCalledTool("grade_call");
      // Nothing to save, so nothing should even ask for approval.
      t.notCalledTool("save_scorecard");
      // The reply says why. Soft: a metric, not a gate.
      t.messageIncludes(row.reason).soft();
    },
  }),
);
