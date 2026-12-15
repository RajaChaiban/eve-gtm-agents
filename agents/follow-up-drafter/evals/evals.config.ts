import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineEvalConfig } from "eve/evals";

// Each eval runs several tool calls with a reasoning model, so allow more time
// than the default. Keep concurrency low: every eval is its own model session.
export default defineEvalConfig({
  timeoutMs: 180_000,
  maxConcurrency: 2,
  // Every tool reads the outbox: an email recorded there counts as sent, so one
  // approved send from an earlier `eve dev` session would make Priya TOO_SOON and
  // fail every eligible eval. No eval here lets a real send run (the approved ones
  // stub send_follow_up), but point the outbox at an empty temp file for the run
  // anyway. As in reply-triage, that the agent server sees this variable has not
  // been checked, because the evals have not been run.
  async setup() {
    const outboxDir = await mkdtemp(join(tmpdir(), "follow-up-drafter-evals-"));
    process.env.HARBOR_OUTBOX_PATH = join(outboxDir, "follow-up-drafter.jsonl");
    return { outboxDir };
  },
  async teardown(context) {
    if (context !== undefined) await rm(context.outboxDir, { recursive: true, force: true });
  },
});
