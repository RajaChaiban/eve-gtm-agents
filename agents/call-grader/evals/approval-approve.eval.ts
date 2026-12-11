import { defineEval } from "eve/evals";
import { gradeMessage, strongCall } from "./shared.ts";

export default defineEval({
  description: "save_scorecard runs only after a person approves it.",
  tags: ["approval"],
  async test(t) {
    // Stub save_scorecard so the eval writes nothing to the local CRM file.
    // The tool's input schema and approval still apply to a stubbed tool.
    const session = await t.session({
      stubs: [
        {
          id: "crm",
          tool: "save_scorecard",
          outcome: { response: { saved: true, id: "eval-stub", status: "saved", callId: strongCall } },
        },
      ],
    });

    const parked = await session.send(gradeMessage(strongCall));
    parked.calledTool("save_scorecard", { status: "pending", count: 1 });

    // The approver sees whose call it is (title, date, rep, account), the total, every
    // score with its quote, and the measures with their flags, not only the call id.
    // The real approval policy ran the checks first, so this grading passed them.
    const request = session.requireInteraction({
      toolName: "save_scorecard",
      optionIds: ["approve", "deny"],
      prompt: (value: unknown) =>
        typeof value === "string" &&
        /^Save this scorecard for CALL-1001 to the CRM\?\nCALL-1001: .+ \(.+\), rep .+, account .+\.\nTotal: [\d.]+\/14 points \(\d+%, (strong|mixed|needs_work)\)\.\n- Confirmed the pain: /.test(
          value,
        ) &&
        /\nMeasures: the rep spoke [\d.]+% of the words, asked \d+ questions, longest monologue \d+ words\.\nMeasure flags:/.test(
          value,
        ),
    });
    const approved = await session.respond([{ interactionId: request.interactionId, optionId: "approve" }]);

    // Completed means the (stubbed) save ran, and it ran once.
    approved.calledTool("save_scorecard", { status: "completed", count: 1 });
    session.calledTool("save_scorecard", { count: 1 });
    t.succeeded();
  },
});
