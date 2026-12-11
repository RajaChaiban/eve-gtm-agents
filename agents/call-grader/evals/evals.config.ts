import { defineEvalConfig } from "eve/evals";

// Each eval reads a whole transcript and makes several tool calls with a
// reasoning model, so allow more time than the default. Keep concurrency low:
// every eval is its own model session.
export default defineEvalConfig({
  timeoutMs: 240_000,
  maxConcurrency: 2,
});
