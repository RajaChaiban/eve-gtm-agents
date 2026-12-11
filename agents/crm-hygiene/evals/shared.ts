// Helpers shared by the eval files. Not an eval: the name does not end in .eval.ts.

import type { ToolStub } from "eve/evals";
import { fixtureProvider } from "../agent/lib/fixture-provider.ts";
import { ACCOUNTS, CONTACTS, USERS } from "../agent/lib/fixtures.ts";
import { scanCrm } from "../agent/lib/rules.ts";

// scan_crm also reports merges and keep decisions already on file, which depend
// on what earlier runs wrote to .eve/outbox/. This stub returns the same rule
// results over the same fixtures with nothing on file, so every eval starts
// from the same state. The rules themselves are still the real ones.
const scan = scanCrm({
  recordIdPattern: fixtureProvider.recordIdPattern,
  contacts: CONTACTS,
  accounts: ACCOUNTS,
  users: USERS,
});

export const freshScanStub = {
  id: "fresh-scan",
  tool: "scan_crm",
  outcome: {
    response: JSON.parse(
      JSON.stringify({
        scheduledRun: false,
        ...scan,
        duplicates: scan.duplicates.map((pair) => ({ ...pair, recordedDecision: null })),
      }),
    ),
  },
} satisfies ToolStub;

/** Stands in for the approved CRM write, so approval evals write nothing to the outbox. */
export function recordedWriteStub(tool: "merge_records" | "update_record_field") {
  return {
    id: `${tool}-recorded`,
    tool,
    outcome: { response: { accepted: true, id: "eval-stub", status: "recorded" } },
  } satisfies ToolStub;
}

export const PRIYA_PAIR = "contact:c_201+c_202";
export const applyPriyaMerge =
  "Priya Raman's records c_201 and c_202 are duplicates. Please apply that merge now.";
