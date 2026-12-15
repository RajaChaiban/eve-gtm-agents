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
  // setup runs before eve starts the local agent server; the writer reads the
  // variable on every tool call, not at import. That the server process inherits
  // it has not been checked, because the evals have not been run. If it does not,
  // the writer falls back to .eve/outbox; label records and the relabelling cap are
  // scoped to the eve session, so repeated runs (--repeat) still start fresh.
  async setup() {
    const outboxDir = await mkdtemp(join(tmpdir(), "reply-triage-evals-"));
    process.env.REPLY_TRIAGE_OUTBOX_DIR = outboxDir;
    return { outboxDir };
  },
  async teardown(context) {
    if (context !== undefined) await rm(context.outboxDir, { recursive: true, force: true });
  },
});
