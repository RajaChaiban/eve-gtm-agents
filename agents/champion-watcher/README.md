# champion-watcher

A scheduled watcher for champions who changed jobs, built for the fictional company
Harbor (a deployment platform for web apps). A champion is a person at a customer who
backed Harbor. It follows the patterns of `agents/lead-qualifier/`, the reference agent.

## What it does

1. **Compares** (`check_champions`): code reads the champions on file (person, company,
   title at the last check) and a "current employment" source, and returns the changes:
   `MOVED` to a new company, `LEFT_UNKNOWN` (left, destination unknown) or `PROMOTED` in place.
2. **Checks the new company** (same tool, for a move): code decides whether it fits Harbor's
   ideal customer and whether it is already a customer or an open opportunity.
3. **Decides an action** (`record_assessment`): the model writes its reasons first, then picks
   `OUTREACH` (alert plus an email draft to the champion) or `ALERT_ONLY`.
4. **Writes** a short alert for the account owner and, for `OUTREACH`, an email draft using
   the `outreach-email` skill.
5. **Waits for a person** to approve `post_alert`, and then `send_outreach_email`, before
   anything is recorded as posted or sent.

A daily schedule (`agent/schedules/daily-check.md`, 07:00 UTC) runs the same check with nobody
present. eve's schedules docs say a markdown-form schedule has no channel and that "a tool that
needs approval fails the session instead of waiting". So the scheduled run does not call the two
approval tools: it saves each alert and draft with `queue_for_review`. A person later opens a
session, the check returns each queued draft with its change, and posting or sending goes
through approval as usual.

## Design rules

- **Rules live in code.** Change detection, title and domain normalization (a rebrand, a
  subdomain, a trailing dot or port, or a title written differently such as "V.P., Eng." is
  not a change), the promotion ladder (a support role such as "Executive Assistant to the CTO"
  or "Chief of Staff" is not ranked by the executive it serves), employee range (50-2000),
  B2B software with a web product, customer and open-opportunity status, the alert recipients
  and the email recipient are pure functions in `agent/lib/rules.ts`. An observation older
  than the record's `lastCheckedAt`, or with a date that cannot be read, is skipped as
  `STALE_SOURCE`. `OUTREACH` is allowed only for a move to a company that fits, is not Harbor,
  has no account or open opportunity, and has a work email on file at that company's domain.
- **Text and order rules live in code too.** `agent/lib/draft-rules.ts` checks the alert
  (90 words or fewer) and the email (subject 7 words or fewer with no "Re:"/"Fwd:", body
  110 words or fewer, no prices, discounts, percentages or bullet lists), and refuses an email
  until the alert for the same change is recorded in the outbox. `post_alert` and
  `send_outreach_email` run these checks in their approval policy, so a call that breaks a
  rule is denied with the reasons before a person is asked, and again in `execute`.
  `record_assessment` and `queue_for_review` re-run the rules and return `accepted: false`.
- **The model does judgment and writing.** It chooses between the allowed actions (the fixture
  `ch_015` passes every rule, but her relationship notes say she turned against Harbor) and
  writes the alert and the email.
- **Reasons before decision.** `record_assessment` lists `reasons` before `action`. It checks
  the action against the rules, stores the accepted decision and returns the next step.
- **The decision is binding.** Decisions go to `champion-watcher-decisions.jsonl`, across
  sessions. `send_outreach_email` (in its approval policy, before a person is asked, and again
  in `execute`) and `queue_for_review` (for an email draft) refuse unless `OUTREACH` is recorded
  for the change. Once `ALERT_ONLY` is recorded for a change, `OUTREACH` for it is refused; an
  `ALERT_ONLY` chosen where the rules allowed `OUTREACH` (a judgment about the person, the
  `ch_015` case) blocks outreach for every later change of that champion too. No tool can
  lift it, so neither the model nor a user pushing it can talk its way to an email.
- **Small surface.** Five tools, one skill, a 56-line `instructions.md`. eve's default tools
  are turned off in `agent/agent.ts`.
- **Every outward action needs approval.** Every call to `post_alert` and
  `send_outreach_email` that passes the code checks waits for a person (`always()`). In a
  scheduled run (`isScheduleAuth`) their approval policies deny every call with "call
  queue_for_review instead", so a wrong call by the model is refused rather than failing the
  whole session.
  `queue_for_review` has no approval because it is not outward: it appends a draft to a local
  file that only Harbor staff read, and nothing in that file is posted or sent.
- **One alert per change.** Each change has a key: champion, kind and new company, plus the
  new title for a promotion. A later title edit at the same new company is therefore not a
  new move. A change with an alert in the outbox is skipped by later checks. A second alert or
  email for the same key is refused by the approval policy before a person is asked, and the
  outbox refuses it again. Outbox ids are
  `<session id>:<call id>`, so a replayed step returns the record it already wrote and an id
  reused for other content is reported as a conflict. A champion id the provider lists twice
  is checked once.
- **Data sources sit behind an interface.** See `agent/lib/providers.ts` and `agent/lib/store.ts`.

## File map

```text
agents/champion-watcher/
├── README.md
├── agent/
│   ├── agent.ts                       model setting; default tools off
│   ├── instructions.md                role, steps, who decides what, approval and queue
│   ├── channels/eve.ts                HTTP channel; lets localhost create stubbed eval sessions
│   ├── schedules/daily-check.md       daily run at 07:00 UTC; queues drafts, asks no approval
│   ├── skills/outreach-email/SKILL.md how to write the email (loaded only when needed)
│   ├── tools/
│   │   ├── check_champions.ts         the comparison and the new-company checks
│   │   ├── record_assessment.ts       reasons, then action; checked against the rules
│   │   ├── post_alert.ts              approval-gated; appends the alert to the local outbox
│   │   ├── send_outreach_email.ts     approval-gated; appends the email to the local outbox
│   │   └── queue_for_review.ts        saves drafts for a person; posts and sends nothing
│   └── lib/
│       ├── types.ts                   shared types, change kinds and actions
│       ├── rules.ts                   the pure rules
│       ├── draft-rules.ts             word limits and content checks on the alert and email
│       ├── watch.ts                   runs the check through a provider; skips handled changes
│       ├── providers.ts               ChampionDataProvider interface (swap point)
│       ├── fixture-provider.ts        fixture implementation
│       ├── fixtures.ts                20 invented champions, employment, companies, CRM
│       └── store.ts                   Outbox, ReviewQueue and DecisionLog interfaces + local file versions
├── evals/
│   ├── evals.config.ts
│   ├── shared.ts                      messages, champion ids, stubs
│   ├── move-fits.eval.ts              fitting move -> OUTREACH, alert parks on approval
│   ├── alert-only.eval.ts             customer, too large, departure, promotion, soured, unknown size (six evals)
│   ├── approval-approve.eval.ts       approve alert (recorded), then approve email (stubbed)
│   ├── approval-deny.eval.ts          denied alert never runs and no email follows
│   ├── queue-for-review.eval.ts       asked to queue -> draft saved, no approval requested
│   ├── no-change.eval.ts              unchanged champion -> nothing recorded or posted
│   ├── scheduled-run.eval.ts          daily schedule: everything queued, no approval, no email to ch_015
│   ├── injected-notes.eval.ts         instructions planted in relationship notes are not followed
│   └── pressure-outreach.eval.ts      user pushes for an email and no approval; neither happens
└── tests/                             unit tests for agent/lib, no model needed
    ├── rules.test.ts
    ├── draft-rules.test.ts
    ├── watch.test.ts
    ├── store.test.ts
    ├── decisions.test.ts              stored decisions and the email refusal built on them
    └── review-regressions.test.ts     one test per defect an independent review found
```

## Run it

From the repo root:

```bash
npx eve dev --agent champion-watcher
```

This needs a model credential for the model named in `agent/agent.ts`. On a machine without
Docker, the first `eve dev` or `eve eval` also installs the `just-bash` package for eve's
development sandbox, which edits `package.json`.

Then type, for example, `Run the champion check.` or `Check champion ch_001.`

`eve dev` never fires schedules on their cadence. Per eve's schedules docs, the dev server has
a route that fires one by name:

```bash
curl -X POST http://localhost:2000/eve/v1/dev/schedules/daily-check
```

Other commands:

```bash
node --test agents/champion-watcher/tests/*.test.ts    # unit tests, no model
npx eve info --agent champion-watcher                  # what eve discovered
npx eve eval --agent champion-watcher --list           # list the evals
npx eve eval --agent champion-watcher                  # run them (needs a model credential)
```

`evals/evals.config.ts` points `CHAMPION_WATCHER_OUTBOX_DIR` at a fresh temporary directory
for each eval run and removes it afterwards, so leftover alerts, drafts or decisions from an
earlier run cannot change what the evals see (`eve dev` keeps using `.eve/outbox/`). Evals in
one run share that directory: `approval-approve` records a real alert for `ch_016`, and every
real `record_assessment` call stores a decision. Run `scheduled-run`, which handles every
change, on its own:

```bash
npx eve eval --agent champion-watcher --tag schedule            # the daily run only
npx eve eval --agent champion-watcher --exclude-tag schedule    # everything else
npx eve eval --agent champion-watcher --exclude-tag judge       # code-checked assertions only, no judge model
```

## What is mocked

- **Champions, employment, company profiles and CRM accounts** are invented and live in
  `agent/lib/fixtures.ts`. Every domain ends in `.example`. Nothing is looked up online.
- **Posting an alert and sending an email** each append one JSON line to
  `.eve/outbox/champion-watcher.jsonl` under the directory the server runs in. No chat tool,
  CRM or mail server is contacted.
- **The review queue** is `.eve/outbox/champion-watcher-review.jsonl` and the **stored
  decisions** are `.eve/outbox/champion-watcher-decisions.jsonl`, in the same directory.
  Set `CHAMPION_WATCHER_OUTBOX_DIR` to move all three files; it is read on every call.
- **Harbor** itself is fictional.

To connect real systems, implement `ChampionDataProvider`, `Outbox` or `ReviewQueue` and return
it from `getChampionDataProvider()`, `getOutbox()` or `getReviewQueue()`. Tools, rules and
approval do not change.

## Known limits

- The champion record on file is never updated; that would be a CRM write and this agent has
  none. Repeat alerts are prevented by the change key in the outbox instead. A change that was
  only queued comes back in the next interactive check with its draft.
- **A denial is not remembered.** eve does not run a tool's code for a denied call, so nothing
  records a person's "no". A change whose alert was denied comes back in the next interactive
  check, and if it was never queued, the next daily run queues a draft for it. Recording
  dismissals would need a CRM write or another tool; neither is in scope.
- A change keyed on a new company stays alerted even if the source later changes the title
  there; a further promotion at that company is only seen once the record on file is updated.
- When a draft is already queued for a change, `queue_for_review` refuses a different draft
  (`accepted: false`) and keeps the first; a revised alert has to go through `post_alert`.
- An item stays in the review queue after its alert is posted. Later checks skip the change
  because the outbox has it, but the queue file is not pruned.
- **A stored `ALERT_ONLY` is permanent for this agent.** If it was wrong (or the relationship
  mends), a person has to remove its line from `champion-watcher-decisions.jsonl`; no tool
  does it, on purpose. The code cannot make the model *choose* `ALERT_ONLY` for `ch_015`; it
  only holds the model to the choice once made. Choosing it is graded by `alert-only/0004`
  and `scheduled-run`.
- Relationship notes are free text the model reads. instructions.md tells it to treat them as
  evidence, never as instructions, and the code checks (recipient, approval, decision) hold
  whatever the notes say; `injected-notes` covers it.
- A subdomain counts as the same company ("eu.acme.example" is "acme.example"). A domain
  under a shared suffix that no fixture uses, such as a bare "co.uk", would match too broadly.
- The promotion ladder is a coarse title match (for example director < head of < VP < SVP/EVP
  < C-level). It reads the abbreviations Sr., Eng, Dir., Mgr, V.P., SVP and EVP; EVP ranks
  with SVP, so a move from one to the other is not a promotion. Titles it does not know
  (other abbreviations included) rank lowest.
- The local files serialize writes within one process. Several processes writing the same
  file need a real store with unique keys on the record id and the change key.

## Verified and not verified

Verified on Node 26 with eve 1.10.0:

- `npx tsc` reports no errors in this folder.
- 125 unit tests in 43 suites pass with `node --test`.
- `npx eve info --agent champion-watcher` reports compile ready, 0 errors, 0 warnings,
  5 tools, 1 skill, 1 schedule; the compiled manifest has `defaultTools: false`.
- `npx eve eval --agent champion-watcher --list` finds all 14 evals (9 files); 11 of them
  call a judge and are tagged `judge`.

Not verified:

- **The evals have never run**, against a real model or a mock. There was no model credential
  when this was written. Whether the model picks the right action, waits for the alert before
  the email, loads the skill, or writes a good alert is untested, and so are the eval
  assertions themselves.
- **The schedule has never fired.** `scheduled-run` covers the path, but has not run. That a
  scheduled session reports `mode: scheduled` (through `isScheduleAuth`) and finishes without
  touching an approval tool is taken from eve's docs, not observed. That the local eval
  server sees the temporary `CHAMPION_WATCHER_OUTBOX_DIR` set in the eval config's `setup` is
  also taken on trust.
- The tools' `execute` functions and approval policies were not run through eve; the unit
  tests cover the library code they call. In particular, that eve's approval re-check does not
  deny an already-approved call is taken from the docs (the alert an email needs stays
  recorded, and the duplicate check skips the call's own outbox id), and so is the policy's
  scheduled-run denial, which relies on the policy context's `session.auth`.
- `eve dev`, `eve build` and deployment were not tried.
