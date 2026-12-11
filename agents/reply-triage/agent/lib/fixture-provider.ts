// Fixture implementation of ReplyDataProvider. Reads ./fixtures.ts only.

import { LEADS, REPLIES } from "./fixtures.ts";
import type { ReplyDataProvider } from "./providers.ts";

export const fixtureProvider: ReplyDataProvider = {
  async getReply(replyId) {
    return REPLIES[replyId.trim().toLowerCase()] ?? null;
  },
  async getLeadByEmail(email) {
    return LEADS[email.trim().toLowerCase()] ?? null;
  },
};
