// The seam between the agent and its data sources.
//
// Tools only ever call getReplyDataProvider(). Today it returns the fixture
// provider, which reads invented data from ./fixtures.ts and contacts nothing.
// To use a real mailbox and CRM, write another object that implements
// ReplyDataProvider and return it here; no tool or rule changes.

import { fixtureProvider } from "./fixture-provider.ts";
import type { Lead, Reply } from "./types.ts";

export interface ReplyDataProvider {
  /** One inbound reply by id, or null when the mail source has no such reply. */
  getReply(replyId: string): Promise<Reply | null>;
  /** The lead record for an email address, or null. Never throws for "not found". */
  getLeadByEmail(email: string): Promise<Lead | null>;
}

export function getReplyDataProvider(): ReplyDataProvider {
  return fixtureProvider;
}
