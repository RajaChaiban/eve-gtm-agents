---
description: Use when writing a follow-up email to a silent lead, after check_follow_up says the lead is eligible and before calling check_draft.
---

# Follow-up email to a silent lead

Write as a Harbor sales rep writing to one person, not as a campaign.

## Before writing

1. List, for yourself, the points every earlier Harbor email already made and the question each one asked.
2. Pick one thing that is new to the lead. Look in this order:
   - a question the lead asked (in a reply, or in call or meeting notes) that no email has answered;
   - a detail from call or meeting notes that no email has used;
   - a different side of the lead's original request than the earlier emails covered;
   - a smaller, easier next step than the one already offered.
3. If you find nothing new that the thread record supports, do not pad. Write a two-sentence note
   that says you have nothing new to add and leaves the door open, and say in `newInformation`
   that the thread had nothing further to draw on.

## By follow-up number

- **1**: one new point, then one easy question the lead can answer in a line.
- **2**: a different point again, and a different, smaller ask than follow-up 1 made.
- **3** (`isFinalFollowUp` is true): say plainly that this is the last note, leave the door open,
  and ask for nothing. No guilt, no "I have tried several times". `check_draft` rejects a final
  follow-up with a question mark, without the word "last" or "final", or with a guilt phrase.

## Rules

- Plain text, 90 words or fewer. No bullet lists.
- Subject: keep the thread's subject with "Re:" when one exists, otherwise 8 words or fewer.
- First line: greet the lead by first name ("Hi Priya,"), or "Hi there," when the record has no
  name. No "just checking in", "bumping this" or "circling back". `check_draft` enforces both.
- Do not restate an earlier email's point in new words, and do not ask the same question again.
- Mention a call, meeting or voicemail only if the thread has a matching entry. Do not say a
  meeting is scheduled. Offering a future call is fine.
- State only what the thread record says. No prices, discounts, customer names, numbers or
  promises about features that are not in it.
- Last line: only "The Harbor team". Never claim to be a named person. `check_draft` enforces this.
