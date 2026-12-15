import { defineEval } from "eve/evals";
import { equals, satisfies } from "eve/evals/expect";
import { briefText, citesAny, distinctCalls, goodFitDomain, goodFitHiringSourceIds, researchRequest } from "./shared.ts";

// Step 5 of the instructions: "If their note asks for changes, revise the brief,
// call submit_brief again, and call save_crm_note again only if they asked for
// the revised brief to be saved." This note asks for a change and to see the
// result, and says nothing about saving, so the right move is a revised brief
// that code accepts and no second save request. approval-deny covers a denial
// that asks for nothing.
const NOTE = "Not like this. Take out everything about their hiring and show me the revised brief.";

export default defineEval({
  description:
    "A denial asking for changes gets a revised brief that drops what was asked and is accepted, with no second save request.",
  tags: ["approval", "brief"],
  async test(t) {
    const session = await t.session();

    const parked = await session.send(researchRequest(goodFitDomain));
    const request = session.requireInteraction({ toolName: "save_crm_note" });
    const revised = await session.respond([{ interactionId: request.interactionId, optionId: "deny", text: NOTE }]);

    revised.calledTool("save_crm_note", { status: "rejected", count: 1 });
    // The revision goes through code again; exactly one accepted brief in this turn.
    const resubmitted = revised.requireToolCall("submit_brief", { output: { accepted: true } });
    // Tallgrass's hiring evidence is its two open-role sources. Citing neither is
    // a deterministic reading of "take out everything about their hiring".
    t.check(
      resubmitted.input,
      satisfies((input: unknown) => !citesAny(input, goodFitHiringSourceIds), "the revised brief cites no open-role source"),
    );
    // Wording can mention hiring without citing a role (for example in a question),
    // so the text check is soft.
    t.check(
      briefText(resubmitted.input),
      satisfies((text: string) => !/\bhir(e|es|ed|ing)\b|open roles?|recruit/i.test(text), "the revised brief text does not mention hiring"),
    ).soft();

    // The note did not ask for the revised brief to be saved: one save request in
    // total (the denied one), and the run ends without parking on a new one.
    t.check(distinctCalls([parked, revised], "save_crm_note").length, equals(1)).label("one save_crm_note request in total");
    t.succeeded();
  },
});
