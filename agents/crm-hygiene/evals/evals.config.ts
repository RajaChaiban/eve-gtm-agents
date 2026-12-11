import { defineEvalConfig } from "eve/evals";

// A review is one scan, seven keep decisions and a summary with a reasoning
// model, so allow more time than the default. Keep concurrency low: every eval
// is its own model session.
export default defineEvalConfig({
  timeoutMs: 240_000,
  maxConcurrency: 2,
});
