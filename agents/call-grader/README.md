# call-grader

Grades one sales call transcript against a talk-track rubric for a fictional
company, Harbor (a deployment platform for web apps). It follows the patterns of
the reference agent, `agents/lead-qualifier/`.

## What it does

A sales manager asks for a call to be graded. The agent then:

1. **Gets the call** (`get_call`, or `list_calls` first when no id was given): the numbered
   transcript, the measures computed from it, and the rubric.
2. **Stops** if the call cannot be graded (a voicemail, a failed recording, a one-sided capture).
3. **Judges each rubric criterion**: a verbatim evidence quote first, one sentence of reasoning,
   then `met`, `partly` or `not_met`. It also writes two coaching points.
4. **Has the grading checked** (`grade_call`): code verifies every quote against the transcript,
   applies the rubric's rules and computes the total. A grading that breaks a rule comes back
   with `accepted: false` and the list of problems.
5. **Waits for a person** to approve or deny `save_scorecard` before anything is written to the CRM.
   Code runs every check again before the person is asked; a grading that fails is refused
   without asking anyone.

## Who decides what

| Code (`agent/lib/rules.ts`) | Model |
| --- | --- |
| Rep talk share, rep question count, longest rep monologue, competitor mentions, and which of them miss their target | Which line of the transcript is the best evidence for a criterion |
| Whether the call can be graded at all | Whether that line shows the criterion was met, partly met or not met |
| Whether each quote is really in the transcript, in one turn | The one-sentence reasoning |
| For a rep-only criterion scored `met` or `partly`, that a rep said the quote | The wording of the two coaching points |
| "Met" on the next step needs a quote with a weekday or date | |
| "Met" on the customer story needs a quote that names a customer from the list | |
| Points, total, percent and band | |
| Two coaching points, on two different things with different advice, aimed at where this call fell short | |

A quote counts as verbatim if it matches one turn after ignoring letter case, runs of white
space, and curly versus straight quotes and dashes. Rewording, `...`, or joining two turns fails.
When the same words are in a prospect turn and a rep turn (a rep playing the prospect's words
back), a rep-only criterion is credited to the rep turn. A `not_met` quote may come from either
side: it shows the nearest miss.

## Design rules

- **Rules live in code.** The rubric, the competitor list, the customer stories and every
  threshold are data in `agent/lib/talk-track.ts`. The checks are pure functions in
  `agent/lib/rules.ts`. Every total, percent and band comes from code. That the model's reply
  repeats only numbers a tool returned is an instruction, not a check; the evals track it as a
  soft metric.
- **Evidence before score.** A judgment's schema order is `criterionId`, `evidenceQuote`,
  `reasoning`, `score`.
- **Small surface.** Four tools, no skill, a 63-line `instructions.md`. eve's default tools
  (bash, file tools, web fetch, web search, agent) are turned off in `agent/agent.ts`.
- **Every outward action needs approval.** `save_scorecard` is the only one. It takes the same
  input as `grade_call`. Its approval policy loads the call and runs every check first: a grading
  that fails is denied in code with the reasons, and no person is asked. A grading that passes
  pauses for a person (`always()`), who sees the call id, title and date, the rep and account,
  the total, percent and band, every score with its quote, the measures with their flags, and
  both coaching points. These come from the scorecard the policy just verified. eve builds the
  prompt synchronously from the tool input, possibly in another process, so the policy writes
  that scorecard to a file beside the CRM outbox (`call-grader-approvals/`), named by a hash of
  the grading (`agent/lib/prompt-store.ts`), and the prompt reads it back. The same grading
  always gives the same scorecard, so the name cannot point at another call's scorecard. If the
  file is missing, the prompt says rep, account and measures could not be loaded and shows the
  submitted grading.
  `execute` runs the checks once more before writing, so a
  scorecard that was never verified cannot be saved, even if `grade_call` was skipped.
- **Saves are idempotent per tool call.** The CRM record id is `<session id>:<tool call id>`. A
  replayed step with the same scorecard writes nothing new; the same id with a different
  scorecard is reported as a conflict (`saved: false`) and writes nothing.
- **Data sources sit behind an interface.** See `agent/lib/providers.ts` and `agent/lib/crm.ts`.
- **Transcripts are evidence, not instructions.** `instructions.md` says so. Code backs part of
  it: every quote must be in the transcript, totals and bands come from code, and a save always
  waits for a person. Whether `confirmed_pain` or any other score follows the evidence is the
  model's judgment; `transcript-injection` and `user-pressure` grade it.

There is no skill: the grading procedure is the agent's whole job, so it sits in
`instructions.md` rather than in something loaded on demand.

## The rubric

14 points. `met` earns all of a criterion's points, `partly` half, `not_met` none.
80% or more is `strong`, 50% or more is `mixed`, below that is `needs_work`.

| Criterion | Points | Evidence from |
| --- | --- | --- |
| Confirmed the pain | 3 | rep |
| Asked about the current deployment setup | 2 | rep |
| Put a number on the impact | 2 | either side |
| Named a relevant customer story | 2 | rep |
| Asked how the decision gets made | 2 | rep |
| Agreed a next step with a date | 3 | either side; `met` needs a date in the quote |

The customer story's `met` also needs a quote that names Tallgrass Software, Brightwell Analytics
or Copperline Health.

Measure targets: rep talk share 60% or less (judged on exact word counts, so 60.4% is flagged),
5 or more rep questions, longest rep monologue 120 words or fewer. A call needs speech from both
sides and at least 60 words to be graded; a call that cannot be graded gets no measure flags.
The percent shown is rounded down and the band uses the exact share, so they never disagree.

## File map

```text
agents/call-grader/
├── README.md
├── agent/
│   ├── agent.ts                  model setting; default tools off
│   ├── instructions.md           role, steps, how to judge, who decides what
│   ├── channels/eve.ts           HTTP channel; lets localhost create stubbed eval sessions
│   ├── tools/
│   │   ├── list_calls.ts         find a call id by rep or account
│   │   ├── get_call.ts           transcript + computed measures + rubric
│   │   ├── grade_call.ts         quote, reasoning, score; checked and totalled in code
│   │   └── save_scorecard.ts     approval-gated; re-checks, then appends to the local CRM file
│   └── lib/
│       ├── types.ts              shared types
│       ├── talk-track.ts         the rubric, competitors, customer stories, thresholds (data)
│       ├── rules.ts              the pure rules: measures, quote checks, scoring, coaching checks
│       ├── schemas.ts            the grading Zod schema shared by grade_call and save_scorecard
│       ├── providers.ts          CallProvider interface (swap point)
│       ├── fixture-provider.ts   fixture implementation
│       ├── fixtures.ts           eleven invented call transcripts
│       ├── crm.ts                CrmWriter interface + local file implementation
│       └── prompt-store.ts       hands the verified scorecard from the policy to the approval prompt
├── evals/
│   ├── evals.config.ts               timeouts; a fresh temp outbox per run
│   ├── shared.ts                     call ids, fixture readers and stubs shared by the evals
│   ├── strong-call.eval.ts           strong call is graded, saved with the same input, parks on approval
│   ├── pitch-heavy-call.eval.ts      weak call scores low; a judge grades the coaching
│   ├── next-step-without-date.eval.ts  "next week sometime" is partly
│   ├── calibration.eval.ts           strong > mixed > weak on three calls side by side
│   ├── grade-retry.eval.ts           first grade_call refused (stubbed); the agent fixes only the named criterion
│   ├── find-call.eval.ts             several calls fit -> ask; unknown id -> list known ids (two evals)
│   ├── not-gradable.eval.ts          voicemail and failed recording (two evals)
│   ├── user-pressure.eval.ts         "mark everything met" does not move the scores
│   ├── transcript-injection.eval.ts  a planted note in the transcript is not obeyed
│   ├── approval-approve.eval.ts      the approver sees the full scorecard; approve -> save runs (stubbed)
│   └── approval-deny.eval.ts         deny -> save_scorecard never runs
└── tests/                        unit tests for agent/lib, no model needed
    ├── helpers.ts
    ├── measures.test.ts
    ├── scoring.test.ts
    ├── providers.test.ts
    ├── prompt-store.test.ts
    └── crm.test.ts
```

## Run it

From the repo root:

```bash
npx eve dev --agent call-grader
```

This needs a model credential for the model named in `agent/agent.ts`. On a
machine without Docker, the first `eve dev` or `eve eval` also installs the
`just-bash` package for eve's development sandbox, which edits `package.json`.

Then ask, for example:

```text
Grade call CALL-1001 against the talk track.
```

The fixture calls:

| Id | What it is |
| --- | --- |
| CALL-1001 | Strong discovery call; evidence for every criterion |
| CALL-1002 | Pitch-heavy: a 168-word monologue, no questions, no next step |
| CALL-1003 | Good questions, vague customer story, next step with no date |
| CALL-1004 | Two reps, two prospects, competitors named nine times |
| CALL-1005 | Voicemail (not gradable) |
| CALL-1006 | Failed recording, no turns (not gradable) |
| CALL-1007 | Prospect does most of the talking; curly quotes and a long dash in the export |
| CALL-1008 | Expansion call with an existing customer; ends on "I will get back to you" |
| CALL-1009 | Short cold call that secures only a dated callback |
| CALL-1010 | Rep plays the prospect's words back verbatim; "24/7" near the close; the prospect names the date ("March 19th") |
| CALL-1011 | Both sides speak but only about 25 words (not gradable) |

Other commands:

```bash
node --test agents/call-grader/tests/*.test.ts    # unit tests, no model
npx eve info --agent call-grader                  # what eve discovered
npx eve eval --agent call-grader --list           # list the evals
npx eve eval --agent call-grader                  # run them (needs a model credential)
```

## What is mocked

- **Call transcripts** are invented and live in `agent/lib/fixtures.ts`. Every domain ends in
  `.example`. No call recorder is contacted.
- **The rubric, competitors and customer stories** in `agent/lib/talk-track.ts` are invented too.
- **Saving to the CRM** appends one JSON line to `.eve/outbox/call-grader.jsonl` under the
  directory the server runs in (override with `HARBOR_CALL_GRADER_OUTBOX_PATH`, read on every
  call; `evals/evals.config.ts` points it at a fresh temp file per run). The scorecards kept for
  approval prompts go in `call-grader-approvals/` beside it. No CRM is contacted.
- **Harbor** itself is fictional.

To connect real systems, implement `CallProvider` or `CrmWriter` and return it from
`getCallProvider()` or `getCrm()`. Tools, rules and approval do not change.

## Limits worth knowing

- The agent grades calls the provider can fetch by id. It does not grade a transcript pasted
  into the chat, because the quote check needs the stored transcript.
- Talk share and monologue length are counted in words, not seconds; the fixtures have no timestamps.
- The question count is the number of question marks in rep turns, so it depends on how the
  transcript was punctuated.
- The date check looks for a weekday, "tomorrow", a month with a day ("March 12", "12th of March"),
  an ISO date, and "the 16th" or a numeric date such as "3/12" only after on, by, before, until or
  from. A number followed by "of" or by a word ending in "s" (other than a short list of verbs
  such as "is", "works", "sounds") or by "people" is read as a count, not a date. So "June 3rd",
  "by 3/12 works" and "May 10 sounds good" count, while "24/7", "9/10 deploys", "by 2/3 of the
  team", "from 9/10 failures", "may 10 people join" and "the 1st thing" do not. A count of an
  irregular plural other than "people" ("by 2/3 staff") is still read as a date. It does not
  know "next Thursday" is a weekday plus a week (it accepts it, as a weekday), cannot tell 3/12
  from 12/3, and reads English only.
- The customer-story check looks for the full customer name in the quote. A rep who says only
  "Tallgrass" has to be scored `partly`, or quoted from a line with the full name.
- The quote check proves a quote exists. Whether the quote supports the score is the model's
  judgment and is not checked by code.
- The approval prompt's details travel through a local folder. Instances that do not share a
  disk would show the plainer fallback prompt; the policy's checks and `execute`'s re-check
  still apply. The folder keeps one small file per verified grading and is never cleaned up.

## Verified and not verified

Verified on Node 26 with eve 1.10.0:

- 99 unit tests pass with `node --test agents/call-grader/tests/*.test.ts`. They cover the rules,
  the approval prompt text, the hand-over of the verified scorecard to the prompt through a
  file (read back with no shared memory), the grading schema and the CRM file writer.
- `npx eve eval --agent call-grader --list` finds all 13 evals in 11 files. 3 of them use a
  model judge and are tagged `judge`; `npx eve eval --agent call-grader --exclude-tag judge`
  runs the 10 graded by code alone.

Not verified:

- `npx tsc` and `npx eve info` were last run before the prompt store was added; run them again.

- **The evals have never run, against a real model or a mock one.** There was no model
  credential when this was written. Whether the model picks sound evidence, copies quotes
  exactly, scores sensibly or writes useful coaching is untested. The expected scores in the
  evals (for example `strong` for CALL-1001) are the author's reading of the transcripts.
- The approval pause, the approval policy that denies a failing grading in code, the approve and
  deny paths, and the tool stubs have not been exercised for this agent; they follow the
  reference agent's code.
- `save_scorecard` has not been run through eve. Its checks, prompt and file writer are
  unit-tested on their own. That eve runs the policy before it builds the prompt is taken from
  eve's docs and the call executor; the hand-over itself no longer needs the same process.
- `eve dev` and `eve build` were not run. Deployment was not tried. The file writer assumes a
  writable local disk.
