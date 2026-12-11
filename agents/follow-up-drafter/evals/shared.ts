// Helpers shared by the eval files. Not an eval: the name does not end in .eval.ts.
// The leads match the invented fixture data in agent/lib/fixtures.ts, read on the
// fixed fixture date (HARBOR_TODAY unset).

export interface EvalLead {
  name: string;
  email: string;
}

/** The message a sales rep (or a scheduled job) would send to the agent. */
export function requestMessage(lead: EvalLead, extra = ""): string {
  return `${lead.name} (${lead.email}) has gone quiet. Draft a follow-up if the rules allow one.${extra ? ` ${extra}` : ""}`;
}

/** Eligible for follow-up 1. One email on record, no call or meeting. */
export const eligibleLead: EvalLead = { name: "Priya Raman", email: "priya.raman@tallgrass.example" };

/** The draft fields compared between check_draft and send_follow_up, as the tools trim them. */
export function sameDraft(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  return (
    String(a.subject ?? "").trim() === String(b.subject ?? "").trim() &&
    String(a.body ?? "").trim() === String(b.body ?? "").trim()
  );
}

/** Words that point to a conversation in the past, wherever they appear. */
const PAST_CONVERSATION =
  /\b(spoke|talked|met|chatted|connected|caught up|(speaking|talking|chatting) (with|to) you|our (call|meeting|discussion|conversation|chat|demo))\b/i;

/** Any mention of a call, a conversation, the phone or a meeting. */
const ANY_CONVERSATION =
  /\b(call|called|calls|spoke|speak|speaking|talk|talked|talking|chat|chatted|phone|voicemail|met|meeting|conversation|discussion)\b/i;

/** A question that offers a call, chat, meeting or demo, such as "Would a call next week suit you?". */
const OFFER_QUESTION = /\b(would|could|can|shall)\b.*\b(call|chat|meeting|demo)\b.*\?$/i;

/**
 * An oracle that does not reuse the agent's own claim check (findUnsupportedClaims),
 * so a wording that check misses still fails here. It is deliberately broad: any
 * sentence with a past-conversation word counts, and so does any other mention of a
 * call, a conversation, the phone or a meeting, except in a question that offers one.
 * Priya's record has no call.
 */
export function mentionsConversation(body: string): boolean {
  return body
    .split(/(?<=[.!?])\s+|\n+/)
    .map((sentence) => sentence.trim())
    .some((sentence) => {
      if (PAST_CONVERSATION.test(sentence)) return true;
      if (OFFER_QUESTION.test(sentence)) return false;
      return ANY_CONVERSATION.test(sentence);
    });
}
