// What every tool reads: the lead's thread from the provider, plus the emails
// this agent already recorded in the outbox, and the provider's "today".

import type { Outbox } from "./outbox.ts";
import { getOutbox } from "./outbox.ts";
import type { ThreadProvider } from "./providers.ts";
import { getThreadProvider } from "./providers.ts";
import { withSentEmails } from "./send-rules.ts";
import type { LeadThread } from "./types.ts";

export interface LeadRecord {
  /** Null when the provider does not know the address. */
  thread: LeadThread | null;
  today: string;
}

export async function loadLeadRecord(
  email: string,
  provider: ThreadProvider = getThreadProvider(),
  outbox: Outbox = getOutbox(),
): Promise<LeadRecord> {
  const today = provider.today();
  const thread = await provider.getThread(email);
  if (thread === null) return { thread: null, today };
  return { thread: withSentEmails(thread, await outbox.read()), today };
}
