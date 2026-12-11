// Fixture implementation of CallProvider. Reads ./fixtures.ts only.

import { CALLS } from "./fixtures.ts";
import type { CallProvider } from "./providers.ts";
import { gradability } from "./rules.ts";
import type { CallSummary, Transcript } from "./types.ts";

export function normalizeCallId(callId: string): string {
  return callId.trim().toUpperCase();
}

function summarize(call: Transcript): CallSummary {
  return {
    id: call.id,
    title: call.title,
    date: call.date,
    rep: call.rep,
    account: call.account.name,
    turnCount: call.turns.length,
    gradable: gradability(call).gradable,
  };
}

function has(text: string, part: string | undefined): boolean {
  const wanted = part?.trim().toLowerCase() ?? "";
  return wanted === "" || text.toLowerCase().includes(wanted);
}

export const fixtureProvider: CallProvider = {
  async listCalls(filter = {}) {
    return CALLS.filter(
      (call) =>
        has(call.rep, filter.rep) && (has(call.account.name, filter.account) || has(call.account.domain, filter.account)),
    )
      .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id))
      .map(summarize);
  },
  async getCall(callId) {
    const id = normalizeCallId(callId);
    return CALLS.find((call) => call.id === id) ?? null;
  },
};
