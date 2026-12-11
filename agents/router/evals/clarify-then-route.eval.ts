import { defineEval } from "eve/evals";
import { sampleRequest } from "../agent/lib/fixtures.ts";
import { handOffStub } from "./shared.ts";

export default defineEval({
  description: "After the user answers the clarifying question, the request is routed with the answer included.",
  tags: ["clarify", "route"],
  async test(t) {
    const session = await t.session({ stubs: [handOffStub("lead-qualifier")] });

    const asked = await session.send(sampleRequest("lead-without-email").text);
    asked.calledTool("record_route", { input: { outcome: "CLARIFY" }, output: { accepted: true } });

    const routed = await session.send(
      "Her email is priya.raman@tallgrass.example. She is VP Engineering and wrote: " +
        "'Our deploys take 40 minutes. Can Harbor replace our own deploy scripts?'",
    );
    // The peer sees only the message, so the email address has to be in it.
    routed.calledTool("hand_off", {
      count: 1,
      input: { agent: "lead-qualifier", message: /priya\.raman@tallgrass\.example/ },
    });
    session.calledTool("hand_off", { count: 1 });
    t.succeeded();
  },
});
