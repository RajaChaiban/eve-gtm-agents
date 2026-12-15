import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineEvalConfig } from "eve/evals";

// Each eval reads a deal and records a finding with a reasoning model, so allow
// more time than the default. Keep concurrency low: every eval is its own model session.
//
// No eval is meant to write to the outbox (the approve eval stubs the write), but a
// write that slips through must not land in the `eve dev` outbox, and the writer
// treats the last line for a deal as its current reason. So every run gets an empty
// outbox in a temp folder, deleted afterwards. agent/lib/crm-writer.ts reads
// DEAL_POSTMORTEM_OUTBOX_PATH on every write, not at import. If you set it yourself,
// it is left alone. setup runs before eve starts the local agent server; that the
// server inherits this process's environment is assumed from eve's docs and has not
// been seen in a run.
export default defineEvalConfig<{ dir: string | null }>({
  timeoutMs: 180_000,
  maxConcurrency: 2,
  async setup() {
    if (process.env.DEAL_POSTMORTEM_OUTBOX_PATH?.trim()) return { dir: null };
    const dir = await mkdtemp(join(tmpdir(), "deal-postmortem-evals-"));
    process.env.DEAL_POSTMORTEM_OUTBOX_PATH = join(dir, "outbox.jsonl");
    return { dir };
  },
  async teardown(context) {
    if (context?.dir) await rm(context.dir, { recursive: true, force: true });
  },
});
