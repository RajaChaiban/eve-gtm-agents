// Keeps the session ledger in step with every finished record_finding call.
// record_finding's execute writes the ledger too; this hook also sees calls
// whose execute was replaced (an eval tool stub), so the rules that read the
// ledger hold for them as well. Both write by call id, so a call counts once.

import { call } from "eve/events";
import { defineHook } from "eve/hooks";
import { z } from "zod";
import { withAccepted, withRefusal } from "../lib/session.ts";
import { updateLedger } from "../lib/state.ts";
import { LOSS_REASONS } from "../lib/types.ts";

const findingInput = z.object({ opportunityId: z.string() });
const findingOutput = z.union([
  z.object({
    accepted: z.literal(true),
    primaryReason: z.enum(LOSS_REASONS),
    writeBackNeeded: z.boolean(),
  }),
  z.object({ accepted: z.literal(false) }),
]);

export default defineHook({
  events: {
    "call.settled"(event, ctx) {
      const observed = call(ctx.view, event.data.callId);
      if (observed?.name !== "record_finding") return;
      const input = findingInput.safeParse(observed.input);
      const output = findingOutput.safeParse(observed.output);
      // A denied call has no tool output of this shape, so it changes nothing.
      if (!input.success || !output.success) return;
      const { opportunityId } = input.data;
      const result = output.data;
      updateLedger((ledger) =>
        result.accepted
          ? withAccepted(ledger, opportunityId, result)
          : withRefusal(ledger, opportunityId, observed.callId),
      );
    },
  },
});
