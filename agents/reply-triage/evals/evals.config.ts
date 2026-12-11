import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineEvalConfig } from "eve/evals";

// Each eval is its own model session with a reasoning model, so allow more time
// than the default and keep concurrency low.
export default defineEvalConfig({
  timeoutMs: 120_000,
  maxConcurrency: 2,
  // label_reply is not stubbed in every eval, so it writes suppression and label
  // lines. Point the writer at a temp folder for the run and delete it afterwards.
  // setup runs before eve starts the local agent server; that the server sees this
  // variable has not been checked, because the evals have not been run.
  async setup() {
    const outboxDir = await mkdtemp(join(tmpdir(), "reply-triage-evals-"));
    process.env.REPLY_TRIAGE_OUTBOX_DIR = outboxDir;
    return { outboxDir };
  },
  async teardown(context) {
    if (context !== undefined) await rm(context.outboxDir, { recursive: true, force: true });
  },
});
