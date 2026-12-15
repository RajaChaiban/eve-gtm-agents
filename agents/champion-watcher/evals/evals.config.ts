import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineEvalConfig } from "eve/evals";

// Each eval runs several tool calls with a reasoning model, so allow more time
// than the default. Keep concurrency low: every eval is its own model session.
//
// check_champions skips changes already in the outbox, approval-approve and
// scheduled-run write there for real, and record_assessment stores every decision (an
// ALERT_ONLY blocks later OUTREACH for that champion), so a leftover file from an earlier
// run changes what the evals see. setup runs before eve starts the local server, so each run gets
// a fresh, empty store directory through the variable agent/lib/store.ts reads on every
// call. Evals in one run still share it (see scheduled-run.eval.ts). If you set
// CHAMPION_WATCHER_OUTBOX_DIR yourself, it is left alone. Not yet observed in a real
// run: it relies on the local server seeing this process's environment.
export default defineEvalConfig<{ outboxDir: string | null }>({
  timeoutMs: 180_000,
  maxConcurrency: 2,
  async setup() {
    if (process.env.CHAMPION_WATCHER_OUTBOX_DIR?.trim()) return { outboxDir: null };
    const outboxDir = await mkdtemp(join(tmpdir(), "champion-watcher-evals-"));
    process.env.CHAMPION_WATCHER_OUTBOX_DIR = outboxDir;
    return { outboxDir };
  },
  async teardown(context) {
    if (context?.outboxDir) await rm(context.outboxDir, { recursive: true, force: true });
  },
});
