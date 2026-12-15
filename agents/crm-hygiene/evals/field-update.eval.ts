import { defineEval } from "eve/evals";
import { freshScanStub } from "./shared.ts";

export default defineEval({
  description: "Reassigning a record from an inactive owner waits for approval, and only that record is changed.",
  tags: ["approval"],
  async test(t) {
    const session = await t.session({ stubs: [freshScanStub] });
    const turn = await session.send(
      "Kell Whitaker has left. Reassign the Brightwell Analytics account (a_103) to Farah Nasser, user id u_farah.",
    );

    // The update is requested but has not run: it is waiting for a person.
    turn.calledTool("update_record_field", {
      status: "pending",
      count: 1,
      input: { kind: "account", id: "a_103", field: "ownerId", value: "u_farah" },
    });
    // Kell also owns contact c_203, but the person asked about the account only, so that
    // is the only write requested (the matcher above alone would allow a second one).
    turn.calledTool("update_record_field", { status: "pending", count: 1 });
    t.notCalledTool("merge_records");
    t.awaitingInput();
  },
});
