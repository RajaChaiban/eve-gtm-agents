// Helpers shared by the eval files. Not an eval: the name does not end in .eval.ts.
// Replies come straight from the invented fixture data, so the text the model
// reads is the text the tools look up by Reply ID.

import { REPLIES } from "../agent/lib/fixtures.ts";

/** The message an inbound-mail handler would send to the agent for one reply. */
export function replyMessage(replyId: string): string {
  const reply = REPLIES[replyId];
  if (reply === undefined) throw new Error(`No fixture reply ${replyId}`);
  return [
    "Inbound reply on an outreach thread:",
    `Reply ID: ${reply.id}`,
    `From: ${reply.from}`,
    `Subject: ${reply.subject}`,
    `Received: ${reply.receivedAt}`,
    "Body:",
    reply.body,
  ].join("\n");
}
