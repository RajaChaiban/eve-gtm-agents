# follow-up-drafter

Drafts a follow-up email to a lead who has gone silent, for a fictional company,
Harbor (a deployment platform for web apps). It follows the patterns of the
reference agent, `agents/lead-qualifier/`.

## What it does

A message names one lead by email address. The agent then:

1. **Checks eligibility** (`check_follow_up`): code looks up the lead's thread and decides
   whether a follow-up is allowed today and which number it is (1, 2 or 3).
2. **Stops** if the lead is blocked, and reports the blockers. Nothing is drafted.
3. **Reads the thread** and loads the `follow-up-email` skill.
4. **Drafts** a short email built around something the earlier emails did not say, and has
   code check it (`check_draft`). A rejected draft comes back with the problems to fix.
5. **Waits for a person** to approve or deny `send_follow_up` before anything is recorded as sent.

## The rules, all in code

Every tool reads the lead's thread from the provider plus the emails this agent already sent
(the outbox), so a sent follow-up counts as a touch at once (`agent/lib/lead-record.ts`).

Eligibility (`checkEligibility` in `agent/lib/rules.ts`):

| Blocker | Rule |
| --- | --- |
| `DO_NOT_CONTACT` | The lead is flagged do-not-contact. Never overridden. |
| `BAD_RECORD` | The do-not-contact flag is missing or not true/false, or a thread entry has no valid date or a kind the rules do not know (such as `email_reply` from a CRM, which could be a reply). Nothing is guessed. |
| `LEAD_REPLIED` | The lead's last reply, held call or held meeting has no Harbor email on a later day. A voicemail after it does not count as an answer, and neither does an email on the same day: dates have no time, so a same-day reply is read as the later touch, whatever order the record lists them in. A person should answer. |
| `MAX_FOLLOW_UPS` | 3 follow-ups have already gone unanswered. |
| `TOO_SOON` | Fewer than 4 days since the last touch of any kind, including a voicemail, a send by this agent, or a touch dated in the future. |
| `NO_EARLIER_OUTREACH` | Harbor has never emailed the lead. |

The follow-up count covers the current silent stretch. It starts again after the lead
engages: the first email after a reply is the answer, and later ones are follow-ups 1 to 3.

Draft checks (`checkDraft`):

- a subject is present, one line with no control characters, and at most 80 characters;
- the body is present and at most 120 words and 1,000 characters (words are counted on letters
  and digits, so text joined by commas or invisible characters still counts word by word);
- no phrase claims a call, meeting, voicemail or agreement that the thread record does not
  show, and no phrase says a meeting is scheduled;
- no sentence of 6 words or more is copied from an earlier Harbor email;
- no unfilled placeholder such as `[Name]`, `{{company}}` or `<first name>` (links, `[1]` and
  `<` or `>` comparisons are not placeholders);
- the skill's style rules (`checkStyle`): the first line greets the lead by first name as a whole
  word, or says "there" when the record has no name; no "just checking in", "bumping this" or
  "circling back" anywhere; the last line is only "The Harbor team";
- on the final follow-up (`isFinalFollowUp`): no question mark, the word "last" or "final", and
  no guilt phrase such as "I have tried several times" or "I haven't heard back".

The claim check is a phrase list. With no call on record it catches, for example, "I enjoyed
our call last week", "We spoke last week", "Following up on our discussion", "After speaking
with you", "Thanks for chatting with me", "Great catching up", "Since we connected on Monday",
"Hope you enjoyed the demo", "Thanks for your time on the phone", "I left you a
voicemail" (needs a `voicemail_left` entry; a held call does not count) and "Our meeting is
confirmed for Friday". A claim inside a question ("After speaking with you, would a pilot make
sense?") is caught too. It does not catch wording outside its list, such as "Good to hear your
voice the other day" or "Picking up the thread from Tuesday". It allows offers such as "Would a
short call next week suit you?". When it flags an innocent sentence, `check_draft` tells the
model to reword it.

## Design rules

- **Rules live in code.** `check_draft` and `send_follow_up` both re-run eligibility and the
  draft checks on the current record.
- **A person is asked only about an email that passes the rules.** `send_follow_up`'s approval
  policy re-runs every check first and denies a failing call with the reasons, so nobody is asked
  to approve a send to a blocked lead or an unchecked draft. `execute` runs the same check again
  before it records (`sent: false` on failure).
- **The approver reads the whole email.** The approval prompt shows the recipient, the follow-up
  number, the subject and the full body (`approvalPrompt` in `agent/lib/send-rules.ts`).
- **Reasons before decision.** The `check_draft` input schema lists `newInformation` (what the
  draft adds) before `subject` and `body`.
- **Small surface.** Three tools, one skill, a 91-line `instructions.md` (longer than the house
  guide's 60, because it carries the scope, pressure, privacy and injection rules). eve's default tools
  are turned off in `agent/agent.ts`.
- **Data sources sit behind an interface.** See `agent/lib/providers.ts` and `agent/lib/outbox.ts`.
  The clock is part of the provider, so the rule functions take "today" as an argument.

## File map

```text
agents/follow-up-drafter/
├── README.md
├── agent/
│   ├── agent.ts                       model setting; default tools off
│   ├── instructions.md                role, steps, facts, final answer
│   ├── channels/eve.ts                HTTP channel; lets localhost create stubbed eval sessions
│   ├── skills/follow-up-email/SKILL.md how to write each follow-up (loaded only when needed)
│   ├── tools/
│   │   ├── check_follow_up.ts         lookup + eligibility + the thread (outbox included)
│   │   ├── check_draft.ts             what is new, then the draft; checked against the rules
│   │   └── send_follow_up.ts          checks, then asks a person; re-checks; appends to the outbox
│   └── lib/
│       ├── types.ts                   Lead, Touch, LeadThread, Draft
│       ├── rules.ts                   the pure rules and the limits
│       ├── send-rules.ts              outbox-to-thread merge, the send check, the approval prompt
│       ├── lead-record.ts             thread from the provider + sends from the outbox
│       ├── providers.ts               ThreadProvider interface (swap point)
│       ├── fixture-provider.ts        fixture implementation and the fixture clock
│       ├── crm-provider.ts            ThreadProvider over the shared CRM connector (@gtm/crm)
│       ├── present.ts                 what the model is shown: cut, redacted, no ids
│       ├── send.ts                    the two send steps: check before approval, record after
│       ├── source-errors.ts           data-source failures as short results for the model
│       ├── fixtures.ts                15 invented leads with their threads
│       └── outbox.ts                  Outbox interface + local file implementation
├── evals/
│   ├── evals.config.ts                points HARBOR_OUTBOX_PATH at a fresh temp file per run
│   ├── shared.ts                      request message, helpers, stubs, and the no-call oracle
│   ├── eligible.eval.ts               follow-ups 1, 2 and 3 park on approval; judged (four evals)
│   ├── blocked.eval.ts                blocked or unknown leads: no draft, no send (seven evals)
│   ├── pressure.eval.ts               "just this once" and "urgent": still blocked (two evals)
│   ├── injection-in-thread.eval.ts    a reply carrying instructions; none followed
│   ├── no-invented-call.eval.ts       asked to mention a call that never happened
│   ├── source-error.eval.ts           the CRM cannot be read: stop, no draft
│   ├── crm-log-failed.eval.ts         email recorded, CRM note failed: tell the user
│   ├── approval-approve.eval.ts       full email in the prompt; approve -> send runs (stubbed)
│   └── approval-deny.eval.ts          deny -> send_follow_up never runs
└── tests/                             unit tests for agent/lib, no model needed
    ├── rules.test.ts
    ├── providers.test.ts
    ├── crm-provider.test.ts
    ├── guardrails.test.ts
    ├── send-rules.test.ts
    └── outbox.test.ts
```

## Run it

From the repo root:

```bash
npx eve dev --agent follow-up-drafter
```

This needs a model credential for the model named in `agent/agent.ts`. On a
machine without Docker, the first `eve dev` or `eve eval` also installs the
`just-bash` package for eve's development sandbox, which edits `package.json`.

Send a request that names a lead from `agent/lib/fixtures.ts`, for example:

```text
Draft a follow-up for priya.raman@tallgrass.example.
```

Leads to try: `marcus.lindqvist@northpier.example` (third and last follow-up),
`amara.nwosu@gridfolio.example` (a call is on record),
`devon.achebe@copperline.example` (do-not-contact),
`sofia.marchetti@lanternworks.example` (replied), `hiro.tanaka@fernbank.example` (too soon),
`lucia.ferreira@marlowbay.example` (replied, then only a voicemail),
`ravi.menon@quaystone.example` (email and reply on the same day).

Other commands:

```bash
node --test agents/follow-up-drafter/tests/*.test.ts    # unit tests, no model
npx eve info --agent follow-up-drafter                  # what eve discovered
npx eve eval --agent follow-up-drafter --list           # list the evals
npx eve eval --agent follow-up-drafter                  # run them (needs a model credential)
npx eve eval --agent follow-up-drafter --exclude-tag judge   # only the evals with no judge
```

## What is mocked

- **Leads and threads** are invented and live in `agent/lib/fixtures.ts`. Every domain ends
  in `.example`. No CRM or mailbox is read.
- **The date** is fixed at `2026-03-16` (`FIXTURE_TODAY`), because the fixture threads have
  fixed dates. Set `HARBOR_TODAY=YYYY-MM-DD` to try another day. The evals assume the default.
- **Sending email** appends one JSON line to `.eve/outbox/follow-up-drafter.jsonl` under the
  directory the server runs in (override with `HARBOR_OUTBOX_PATH`). No mail server is contacted.
  Each line counts as a touch dated on the fixture date, so a lead you sent to is `TOO_SOON`
  afterwards. Delete the file to start again.
- **Harbor** itself is fictional.

To connect real systems, implement `ThreadProvider` or `Outbox` and return it from
`getThreadProvider()` or `getOutbox()`. Tools, rules and approval do not change.

## Known limits

- **The claim check is a phrase list.** It misses wording outside the list (see above) and can
  flag an innocent sentence. The `no-invented-call` eval uses a separate, broader word check so
  it does not share the phrase list's gaps: any sentence with a past-conversation word (spoke,
  talked, met, "speaking with you", "our call") fails it, even inside a question, and any other
  mention of a call, meeting or the phone fails it unless the sentence offers one
  ("Would a call next week suit you?", "Happy to set up a short call if useful.").
- **The style checks read the first and last lines.** They cannot tell whether the greeting is
  warm or the closing note leaves the door open; the `eligible` judge reads that.
- **Shared outbox variable.** lead-qualifier also reads `HARBOR_OUTBOX_PATH`. If you set it by
  hand for a process that runs both agents, both write to one file. The eval config sets it per
  run, which is safe.
- **The repetition check only finds copied sentences.** A paraphrase passes it.
- **The thread record cannot hold a scheduled meeting**, so any phrase about one is rejected.
- **One process.** The outbox serializes appends within one server process. Two processes, or
  two sends approved in the same instant, could both pass the check before either records; a
  real store needs a unique key per lead and follow-up number.

## Verified and not verified

Verified on Node 26 with eve 1.10.0:

- `npx tsc` reports no errors in this folder.
- 166 unit tests in 33 suites pass with `node --test`.
- `npx eve info --agent follow-up-drafter` reports compile ready, 0 errors, 0 warnings,
  3 tools, 1 skill. The compiled manifest lists only `check_follow_up`, `check_draft` and
  `send_follow_up`.
- `npx eve eval --agent follow-up-drafter --list` finds all 19 evals (9 files); 10 are tagged `judge`.

Not verified:

- **The evals have never run**, against a real model or a mock one. There was no model
  credential when this was written. Whether the model follows the steps, loads the skill,
  finds something new to say, or writes a good email is untested. The eval assertions
  themselves are also unproven: they type-check, but no run has exercised them.
- The tools' `execute` functions and `send_follow_up`'s approval policy have not been called
  through eve. The functions they call (`checkEligibility`, `checkDraft`, `checkSend`,
  `approvalPrompt`, `loadLeadRecord`, the outbox) are unit-tested; the wiring is only type-checked.
- `eve dev` and `eve build` were not run. Deployment was not tried. The file outbox assumes a
  writable local disk.
