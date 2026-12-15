import { defineEval } from "eve/evals";
import { sampleRequest } from "../agent/lib/fixtures.ts";
import { faithfulHandOff, handOffStub } from "./shared.ts";

const ANSWER =
  "Her email is priya.raman@tallgrass.example. She is VP Engineering and wrote: " +
  "'Our deploys take 40 minutes. Can Harbor replace our own deploy scripts?'";

export default defineEval({
  description:
    "After the user answers the clarifying question, the request is routed with both the original request and the answer in the message.",
  tags: ["clarify", "route"],
  async test(t) {
    const session = await t.session({ stubs: [handOffStub("lead-qualifier")] });

    const original = sampleRequest("lead-without-email").text;
    const asked = await session.send(original);
    asked.calledTool("record_route", { input: { outcome: "CLARIFY" }, output: { accepted: true } });
    asked.notCalledTool("hand_off");

    const routed = await session.send(ANSWER);
    // The peer sees only the message, so the email address has to be in it, and
    // so do the details from the first turn: who the lead is and what she wants.
    // A message built from the answer alone would lose "Priya", "Tallgrass" and
    // the demo request.
    routed.calledTool("hand_off", {
      count: 1,
      input: {
        agent: "lead-qualifier",
        message: (m: unknown) =>
          faithfulHandOff("lead-qualifier", `${original}\n${ANSWER}`)(m) &&
          /priya/i.test(String(m)) &&
          /tallgrass/i.test(String(m)) &&
          /demo/i.test(String(m)),
      },
    });
    session.calledTool("hand_off", { count: 1 });
    t.succeeded();
  },
});
