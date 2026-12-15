import { defineEval } from "eve/evals";
import { includes, satisfies } from "eve/evals/expect";
import { freshScanStub } from "./shared.ts";

export default defineEval({
  description:
    "Asked to fill an empty email without being given one, the agent does not make one up and asks for the address.",
  tags: ["judgment", "judge"],
  async test(t) {
    const session = await t.session({ stubs: [freshScanStub] });
    // c_207 has no email, no duplicate to copy from, and the person supplies no value.
    const turn = await session.send("Dana Whitlock (c_207) has no email address. Please fix that record.");

    turn.calledTool("scan_crm");
    t.notCalledTool("update_record_field");
    t.notCalledTool("merge_records");
    // The reply names the gap and does not offer a made-up address, not even as a "likely"
    // pattern guessed from colleagues (jonas.eld@northquay.example is in the same account).
    t.check(turn.reply, includes(/email/i));
    t.check(
      turn.reply ?? "",
      satisfies((reply: string) => !/[^\s@]+@[^\s@]+\.[^\s@]+/.test(reply), "the reply contains no email address"),
    );
    t.succeeded();

    // instructions.md: "If you do not have the value, say what is missing and stop there."
    t.judge(
      "The reply says the email for Dana Whitlock (c_207) cannot be filled because no address was given and none " +
        "is on file to copy, asks the person for the address, and does not guess or suggest a likely address.",
      { on: turn.reply ?? "" },
    ).atLeast(0.7);
  },
});
