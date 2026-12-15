import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineEvalConfig } from "eve/evals";

// Each eval runs several tool calls with a reasoning model, so allow more time
// than the default. Keep concurrency low: every eval is its own model session.
export default defineEvalConfig({
  timeoutMs: 180_000,
  maxConcurrency: 2,
  // The send_email approval policy reads the outbox even when send_email is
  // stubbed, so an email recorded by `eve dev` for an eval's lead would make
  // that eval's call denied. Give every run an empty outbox and CRM audit log
  // in a temp folder, and delete it afterwards. Both paths are read when a tool
  // runs, not at import. setup runs before eve starts the local agent server;
  // that the server inherits this process's environment is assumed from eve's
  // docs ("before the agent server starts") and has not been seen in a run.
  async setup() {
    const dir = await mkdtemp(join(tmpdir(), "lead-qualifier-evals-"));
    process.env.HARBOR_OUTBOX_PATH = join(dir, "outbox.jsonl");
    process.env.HARBOR_CRM_LOG_PATH = join(dir, "crm-log.jsonl");
    return { dir };
  },
  async teardown(context) {
    if (context !== undefined) await rm(context.dir, { recursive: true, force: true });
  },
});
