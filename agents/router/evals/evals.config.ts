import { defineEvalConfig } from "eve/evals";

// Each eval runs two or three tool calls with a reasoning model, so allow more
// time than the default. Keep concurrency low: every eval is its own model session.
export default defineEvalConfig({
  timeoutMs: 180_000,
  maxConcurrency: 2,
});
