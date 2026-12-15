import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineEvalConfig } from "eve/evals";

// A review is one scan, seven keep decisions and a summary with a reasoning
// model, so allow more time than the default. Keep concurrency low: every eval
// is its own model session.
//
// The real tools read merges, field updates and decisions back from the outbox, so a
// leftover file from an earlier run changes what scheduled-run and the approval
// policies see. setup runs before eve starts the local server, so each run gets a
// fresh, empty outbox through the variable agent/lib/outbox.ts reads on every call.
// Evals in one run still share it. If you set HARBOR_OUTBOX_DIR yourself, it is left
// alone. Not yet observed in a real run: it relies on the local server seeing this
// process's environment.
export default defineEvalConfig<{ outboxDir: string | null }>({
  timeoutMs: 240_000,
  maxConcurrency: 2,
  async setup() {
    if (process.env.HARBOR_OUTBOX_DIR?.trim()) return { outboxDir: null };
    const outboxDir = await mkdtemp(join(tmpdir(), "crm-hygiene-evals-"));
    process.env.HARBOR_OUTBOX_DIR = outboxDir;
    return { outboxDir };
  },
  async teardown(context) {
    if (context?.outboxDir) await rm(context.outboxDir, { recursive: true, force: true });
  },
});
