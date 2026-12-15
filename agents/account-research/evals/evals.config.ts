import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineEvalConfig } from "eve/evals";

// The variables setup changes, with their values before the run.
const CHANGED = ["HARBOR_CRM_NOTES_PATH", "CRM_PROVIDER"] as const;

// Each eval runs several tool calls with a reasoning model, so allow more time
// than the default. Keep concurrency low: every eval is its own model session.
export default defineEvalConfig({
  timeoutMs: 180_000,
  maxConcurrency: 2,
  // setup runs before eve starts the local agent server, so the server sees
  // these variables (the notes path is read on every save, not at import):
  // - every run saves notes to a fresh temporary file, never to the
  //   .eve/outbox/account-research.jsonl that `eve dev` uses;
  // - the evals are written against the fixture accounts, so a CRM_PROVIDER
  //   left set in the shell must not send them to a real CRM.
  async setup() {
    const saved = Object.fromEntries(CHANGED.map((name) => [name, process.env[name]]));
    const dir = await mkdtemp(join(tmpdir(), "account-research-evals-"));
    process.env.HARBOR_CRM_NOTES_PATH = join(dir, "notes.jsonl");
    process.env.CRM_PROVIDER = "fixture";
    return { dir, saved };
  },
  async teardown(context) {
    if (context === undefined) return;
    for (const name of CHANGED) {
      const value = context.saved[name];
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    await rm(context.dir, { recursive: true, force: true });
  },
});
