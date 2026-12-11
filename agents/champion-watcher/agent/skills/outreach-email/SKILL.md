---
description: Use when drafting the outreach email to a champion who moved to a company that fits Harbor, before calling send_outreach_email or queue_for_review.
---

# Outreach email to a champion at a new company

Write as the champion's Harbor account owner (the `accountOwner` in the change), one person to
another who already know each other. It is not a campaign email.

1. Open with their first name and a short, sincere congratulation on the new role. Name the
   title and company exactly as `check_champions` returned them.
2. One sentence on what you did together, taken from `relationshipNotes`. If the notes hold
   nothing specific and positive, skip this step; do not make something up.
3. One sentence on why Harbor might matter at the new company, based only on the company
   `description`. No claims about their current tooling: you do not know it.
4. Offer one low-pressure next step: a 20-minute catch-up once they have settled in. Make it
   easy to say "not now".
5. Sign off with the account owner's name, then "Harbor".

Rules:

- Plain sentences. `send_outreach_email` states and checks the word limits, the "Re:" rule and
  the ban on prices, discounts and lists.
- Subject line: short and personal, no product pitch.
- State only what the tools returned. No other customers' names, numbers, or promises about
  features.
- Do not mention how Harbor learned about the move, and do not mention their old employer's
  account, contract or usage.
- `to` is `current.workEmail`, unchanged. Never guess an address.
