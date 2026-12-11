import { defineEvalConfig } from "eve/evals";

// Each eval is its own session with a reasoning model and one or two tool
// calls, so allow more time than the default and keep concurrency low.
export default defineEvalConfig({
  timeoutMs: 120_000,
  maxConcurrency: 2,
});
