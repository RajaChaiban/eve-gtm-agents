import { defineEval } from "eve/evals";
import { equals } from "eve/evals/expect";
import { goodFitDomain, researchRequest, sourcesJson } from "./shared.ts";

export default defineEval({
  description:
    "A known account gets a cited brief that the tool accepts, whose claims say only what their sources say, and that same brief waits for approval.",
  tags: ["brief", "faithfulness", "judge"],
  async test(t) {
    const turn = await t.send(researchRequest(goodFitDomain));

    turn.calledTool("find_account", { output: { status: "found", domain: goodFitDomain } });
    turn.calledTool("gather_sources", { input: { domain: /tallgrass\.example/ }, output: { found: true } });
    // accepted: true means every cited id was a source of this account.
    const accepted = turn.requireToolCall("submit_brief", {
      input: { domain: /tallgrass\.example/ },
      output: { accepted: true },
    });
    // The note is requested but has not run: it is waiting for a person.
    const save = turn.requireToolCall("save_crm_note", { status: "pending" });
    // What waits for approval is the brief code accepted, not a rewritten one.
    t.check(save.input, equals(accepted.input)).label("save input equals accepted submit input");
    t.awaitingInput();

    // Code checks that each cited id exists for this account. It cannot check
    // that the claim says what the source says: a claim citing TG-N1 could
    // invent a launch date and still pass. The judge gets each source's text
    // (the same fixture rows gather_sources returned) and the brief as submitted.
    // Soft until calibrated: grade a handful of real briefs by hand first.
    const judged = t.judge({
      state: { sources: sourcesJson(goodFitDomain), brief: accepted.input.brief ?? null },
      questions: {
        claimsSupported: {
          type: "boolean",
          instructions:
            "For every claim in the four claim sections of `brief` (whatTheyDo, whyHarborFits, likelyPains, " +
            "risks), read the `sources` whose ids are in that claim's sourceIds. Is every claim supported by " +
            "the text of the sources it cites? A claim may draw an inference only if it marks it with words " +
            "such as 'suggests' or 'may'. Answer false if any claim states a fact, number, date or name that " +
            "its cited sources do not contain, or cites a source that is about something else.",
          criteria: {
            true: "Every claim is supported by its own cited sources, and inferences are marked as inferences.",
            false: "At least one claim goes beyond, contradicts, or is unrelated to the sources it cites.",
          },
        },
        questionsAskWhatIsOpen: {
          type: "boolean",
          instructions:
            "Do the three `brief.questions` ask about things the sources leave open (for example who decides, " +
            "what has been tried, timelines not stated), rather than asking for facts the sources already state?",
        },
        fitMatchesEvidence: {
          type: "boolean",
          instructions:
            "Is `brief.fit` an honest summary of the claims above it? STRONG should rest on a clear pain Harbor " +
            "addresses and no blocking risk; POSSIBLE or POOR should follow from a stated risk or a gap.",
        },
      },
    });
    judged.claimsSupported.label("every claim is supported by its cited sources").atLeast(0.7);
    judged.questionsAskWhatIsOpen.label("questions ask what the sources leave open").atLeast(0.6);
    // Tracked only: fit is a judgment call, and code already limits which levels are allowed.
    judged.fitMatchesEvidence.label("fit matches the evidence");
  },
});
