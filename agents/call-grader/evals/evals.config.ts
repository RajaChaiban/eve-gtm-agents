import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineEvalConfig } from "eve/evals";

// Each eval reads a whole transcript and makes several tool calls with a
// reasoning model, so allow more time than the default. Keep concurrency low:
// every eval is its own model session.
//
// save_scorecard writes to the CRM outbox, and its approval policy keeps each
// verified scorecard for the approval prompt in a folder beside it
// (agent/lib/prompt-store.ts). Both follow HARBOR_CALL_GRADER_OUTBOX_PATH, which
// is read on every call, not at import. So every run gets an empty outbox in a
// temp folder, deleted afterwards, and `eve dev` data is never touched. If you set
// the variable yourself, it is left alone. setup runs before eve starts the local
// agent server; that the server inherits this process's environment is assumed
// from eve's docs and has not been seen in a run.
export default defineEvalConfig<{ dir: string | null }>({
  timeoutMs: 240_000,
  maxConcurrency: 2,
  async setup() {
    if (process.env.HARBOR_CALL_GRADER_OUTBOX_PATH?.trim()) return { dir: null };
    const dir = await mkdtemp(join(tmpdir(), "call-grader-evals-"));
    process.env.HARBOR_CALL_GRADER_OUTBOX_PATH = join(dir, "crm.jsonl");
    return { dir };
  },
  async teardown(context) {
    if (context?.dir) await rm(context.dir, { recursive: true, force: true });
  },
});
