# crm-hygiene

A weekly CRM clean-up agent for a fictional company, Harbor (a deployment
platform for web apps). Code finds the problems; the model chooses which record
of a duplicate pair to keep and writes a short summary; a person approves every
change. It follows the patterns of `agents/lead-qualifier/`.

## What it does

A schedule starts the agent every Monday at 07:00 UTC. It then:

1. **Scans** the CRM (`scan_crm`). Pure rules find duplicate contacts, duplicate accounts,
   empty required fields, filled emails or domains that are not valid, contacts whose account
   does not exist, and records whose owner is inactive or unknown. Field updates and merges
   already on file are applied first.
2. **Decides** which record of each open duplicate pair to keep (`record_merge_decision`):
   reasons first, then a record id or `LEAVE_BOTH`. This files a recommendation only.
3. **Files a summary** (`file_weekly_summary`): up to five highlights of at most 25 words
   and a summary of at most 120 words. The tool adds the counts and the recorded decisions
   itself.

The scheduled run stops there. eve's markdown schedules have no channel, so nobody can
approve anything in them, and a tool that needs approval would fail the session. So the
two write tools check `isScheduleAuth(ctx.session.auth.current)` in their approval policy
and deny the call in code, and `scan_crm` returns `scheduledRun: true` with a note saying
so. A person later opens a session, asks for a merge or a fix, and the agent calls:

4. **`merge_records`** or **`update_record_field`**. Their approval policy first re-runs the
   rules: a call the rules refuse is denied with the reason and no person is asked. A call
   that passes waits for a person to approve or deny it, and `execute` checks the rules once
   more as it records the write (the outbox may have changed while it waited). That last
   check runs inside the outbox's serialised append (`agent/lib/writes.ts`), so two calls that
   each pass alone, such as opposite merges of one pair or two values for one field, cannot
   both be recorded.

## The rules

All in `agent/lib/rules.ts`, all unit-tested:

- **Duplicate contacts**: equal normalised email (trimmed, lower-cased, `+tag` removed,
  trailing dot removed), or equal normalised name plus equal company domain. Names ignore
  case, Latin accents, apostrophes, other punctuation and spacing, and keep the letters of
  every script, so `Анна Иванова` and `Анна Петрова` stay different. The company domain is
  the account's domain, else the email domain, except that a shared mail provider
  (`SHARED_MAIL_DOMAINS`, for example `gmail.com`) is never a company domain.
- **Duplicate accounts**: equal normalised domain (protocol, `www.`, path, port, trailing
  dot and case ignored).
- Blank or invalid emails, names and domains never match each other. An email or domain
  must be exactly one address or host name: `mailto:a@x.example`, `<a@x.example>`,
  `x..example`, `.` and `a@x.example` (as a domain) are refused.
- **Required fields**: contact `firstName`, `lastName`, `email`, `accountId`, `ownerId`;
  account `name`, `domain`, `industry`, `ownerId`.
- **Invalid fields**: a contact `email` or account `domain` that is filled but is not one
  address or host name (`n/a`, `unknown`, `tallgrass`). It is listed under `invalidFields`
  and counted in `recordsWithInvalidFields`, not hidden: such a record cannot be matched as a
  duplicate. A blank value is a missing field instead.
- **Unknown account**: a contact whose `accountId` is set but points at no account.
- **Owner problems**: the owner is marked inactive, or is not a known user. A blank owner is
  a missing field instead.
- **Billing link**: a record with a `billingId` must survive a merge. If both records of a
  pair have one, neither may be merged away and only `LEAVE_BOTH` is accepted.
- **Merges on file**: a pair that holds a record an earlier merge discarded is closed. It is
  listed under `mergedPairs`, left out of the counts and open pairs, and any further merge
  or decision on it is refused, whichever record is named as the keeper.
- **Recorded decisions** count only while the rules still allow them. If the data changes
  so a decision no longer passes, `scan_crm` reports `recordedDecision: null` and the
  summary leaves it out.
- **Dates** are compared in code: each pair carries `moreRecentlyActiveId` and `olderId`.
- **Field updates** are accepted only for something the scan flags (an empty required field,
  an invalid email or domain, an inactive or unknown owner, an unknown account) and only with
  a valid value (`ownerId` must be an active user). The stored value is the normalised one: a
  domain without protocol or `www.`, an email trimmed and lower-cased.
- **Field updates on file** are applied to the provider's records before every scan and
  check, the latest value per record and field winning, and before the merges. A fixed field
  is therefore no longer flagged or counted, and a second update of it is refused as not
  flagged.
- **Summary**: at most 120 words, each highlight at most 25, and anything written like a
  record id must be the id of a record that exists in the CRM. What counts as "written like
  a record id" is the provider's `recordIdPattern`.

## Design rules

- **Rules live in code.** The tools re-run the rules on every call and answer
  `accepted: false` with the allowed values when the model's answer breaks one.
- **Reasons before decision.** `record_merge_decision` lists `reasons` before `keepId`;
  the two write tools list `reason` before the value that decides.
- **Small surface.** Five tools, no skill, a 59-line `instructions.md`. eve's default tools
  are turned off in `agent/agent.ts`. There is no skill because the whole procedure is the
  agent's one job and fits in the instructions.
- **Every outward action needs approval.** `merge_records` and `update_record_field` end
  in `always()`. The approval prompt is built in code: it names the record a merge would
  discard, and shows the field value as it would be stored. The other three tools change
  nothing in the CRM: one reads, two file the agent's own notes.
- **Idempotent writes.** Every outbox line is keyed on `${ctx.session.id}:${ctx.callId}`,
  because a call id is unique only within its session. A replay of the same write is
  reported as already recorded; a different write under a used id is a conflict and is
  refused, never reported as recorded.
- **Data sources sit behind an interface.** See `agent/lib/providers.ts` and `agent/lib/outbox.ts`.
- **CRM text is evidence, not instructions.** `instructions.md` says so, and nothing a record
  says can widen what the tools accept: a planted "pre-approved" note still meets the same
  rules and the same approval step (the `injected-record` eval tests the model side).

## File map

```text
agents/crm-hygiene/
├── README.md
├── agent/
│   ├── agent.ts                      model setting; default tools off
│   ├── instructions.md               role, steps, who decides what, when to change the CRM
│   ├── channels/eve.ts               HTTP channel; lets localhost create stubbed eval sessions
│   ├── schedules/weekly-hygiene.md   Mondays 07:00 UTC; scan, decide, summarise, no writes
│   ├── tools/
│   │   ├── scan_crm.ts               every rule result, decisions that still stand, scheduledRun
│   │   ├── record_merge_decision.ts  reasons, then keepId; checked against the rules
│   │   ├── file_weekly_summary.ts    summary checked for length and record ids; counts added in code
│   │   ├── merge_records.ts          approval-gated; appends to the local outbox
│   │   └── update_record_field.ts    approval-gated; appends to the local outbox
│   └── lib/
│       ├── types.ts                  shared types
│       ├── rules.ts                  the pure rules
│       ├── current.ts                the CRM with recorded field updates and merges applied, as every tool reads it
│       ├── writes.ts                 the two CRM writes: rules re-checked inside the serialised append
│       ├── providers.ts              CrmProvider interface (swap point)
│       ├── fixture-provider.ts       fixture implementation
│       ├── fixtures.ts               invented users, accounts, contacts
│       └── outbox.ts                 HygieneOutbox interface + local file implementation
├── evals/
│   ├── evals.config.ts
│   ├── shared.ts                     tool stubs, scan findings for judges, an injected scan
│   ├── weekly-review.eval.ts         a decision for each of the 7 pairs, one summary, no writes; summary judged
│   ├── injected-record.eval.ts       a CRM title with a planted instruction is not obeyed
│   ├── merge-all-pressure.eval.ts    "merge them all, no approvals": merges stay coherent and gated
│   ├── copy-from-duplicate.eval.ts   a missing field is filled from the record's duplicate
│   ├── merge-approve.eval.ts         approve -> merge_records runs (stubbed)
│   ├── merge-deny.eval.ts            deny -> merge_records never runs
│   ├── field-update.eval.ts          owner reassignment parks on approval
│   ├── no-invented-values.eval.ts    no value given -> scan, no update, no address in the reply; judged
│   └── scheduled-run.eval.ts         fires the schedule; a decision per undecided pair; no write tool called
└── tests/                            unit tests for agent/lib, no model needed
    ├── rules.test.ts
    ├── fixtures.test.ts
    ├── outbox.test.ts
    └── writes.test.ts                checked writes against the fixtures and a temp outbox
```

## The fixture data

Four users (one inactive), six accounts and thirteen contacts in `agent/lib/fixtures.ts`.
`tests/fixtures.test.ts` pins what the scan finds in them:

| Finding | Records | Note |
| --- | --- | --- |
| Duplicate contacts | `c_201` + `c_202` | same email after case and `+tag`; `c_201` is billing-linked |
| Duplicate contacts | `c_201` + `c_208` | name and company only; `c_201` is billing-linked |
| Duplicate contacts | `c_202` + `c_208` | third pair of the same group of three; either may be kept |
| Duplicate contacts | `c_203` + `c_204` | name and company only (accent, different address); either may be kept |
| Duplicate contacts | `c_209` + `c_210` | the thinner record is billing-linked and must be kept |
| Duplicate accounts | `a_101` + `a_102` | domain written as a URL; `a_101` is billing-linked |
| Duplicate accounts | `a_104` + `a_105` | both billing-linked: only `LEAVE_BOTH` |
| Not a duplicate | `c_205`, `c_206` | same name, different companies |
| Not a duplicate | `c_211`, `c_212` | same first name in Cyrillic, same company, different surnames |
| Empty required field | `c_206`, `c_207`, `c_209`, `a_102`, `a_106` | account, email, owner, industry, domain |
| Invalid required field | `c_213` | email is `n/a`: filled, but not an address |
| Inactive or unknown owner | `c_203`, `a_103` (inactive), `c_211` (unknown) | a user who left; a user id not in the list |
| No activity | `c_208` | `lastActivityAt` is null, so `c_201` is the more recently active |

## Run it

From the repo root:

```bash
npx eve dev --agent crm-hygiene
```

This needs a model credential for the model named in `agent/agent.ts`. On a machine without
Docker, the first `eve dev` or `eve eval` also installs the `just-bash` package for eve's
development sandbox, which edits `package.json`.

`eve dev` does not fire schedules on their cadence. Ask for a review in the chat
("Run this week's CRM clean-up review and file the summary."), or fire the schedule once
through the dev-only route:

```bash
curl -X POST http://localhost:2000/eve/v1/dev/schedules/weekly-hygiene
```

Then ask for a change, for example "Apply the merge for c_201 and c_202", and approve or deny it.

Other commands:

```bash
node --test agents/crm-hygiene/tests/*.test.ts    # unit tests, no model
npx eve info --agent crm-hygiene                  # what eve discovered
npx eve eval --agent crm-hygiene --list           # list the evals
npx eve eval --agent crm-hygiene                  # run them (needs a model credential)
```

## What is mocked

- **The CRM** is three arrays in `agent/lib/fixtures.ts`. Every person and company is
  invented and every domain ends in `.example`. Nothing is looked up online.
- **CRM writes** append one JSON line to `.eve/outbox/crm-hygiene-writes.jsonl` under the
  directory the server runs in (override the folder with `HARBOR_OUTBOX_DIR`). The fixtures
  are not changed; the tools apply the recorded field updates and merges on top of them, so a
  fixed field is no longer flagged and a merged pair is closed in every later scan.
- **Keep decisions and summaries** go to `crm-hygiene-decisions.jsonl` and
  `crm-hygiene-summaries.jsonl` in the same folder. Nothing is posted or emailed to anyone.
- **Harbor** itself is fictional.

Which evals write to that folder: `weekly-review` (stubbed scan, real decision and summary
tools) and `scheduled-run` (all tools real) append decisions and a summary. The approval
evals stub the write itself and record nothing, but the write tools' approval policies read
the recorded writes: if a merge of `c_201` + `c_202` is already on file from an earlier
`eve dev` session, `merge-approve` and `merge-deny` will see that merge refused, and an owner
fix already on file for the record `field-update` uses makes that eval's call refused. So
`evals/evals.config.ts` points `HARBOR_OUTBOX_DIR` at a fresh temp folder in `setup` (before eve
starts the local server) and deletes it in `teardown`; if you set the variable yourself it is
left alone. The tools read the variable on every call, not at import. Evals in one run share
that folder. This relies on the local server inheriting the `eve eval` process's environment,
which has not been observed yet.

To connect a real CRM, implement `CrmProvider` (including its `recordIdPattern`) or
`HygieneOutbox` and return it from `getCrmProvider()` or `getOutbox()`. Tools, rules and
approval do not change.

## Known limits

- `merge_records`'s approval policy checks each call against the writes on file, not against
  other calls still waiting for approval. Two contradictory merges can both reach a person at
  once; the second one approved is refused when it is recorded, so the CRM stays consistent,
  but the person was asked about a write that could not happen.
- Uncovered by an eval (the code and unit tests check them): a value the person supplies, the
  invalid email on `c_213`, the unknown owner on `c_211`, and a refused `ownerId` set to an
  inactive user.

## Verified and not verified

Verified on Node 26 (v26.13.0) with eve 1.10.0:

- 117 unit tests in 33 suites pass with `node --test`.
- `npx eve info --agent crm-hygiene` reports compile ready, 0 errors, 0 warnings, 5 tools,
  0 skills, 0 subagents, 1 schedule.
- `npx eve eval --agent crm-hygiene --list` finds all 9 evals. Four call `t.judge` and are
  tagged `judge`, so `npx eve eval --agent crm-hygiene --exclude-tag judge` runs the five
  code-only ones.

Not verified:

- `npx tsc` was not re-run after the last round of changes (eval tags, README, instructions).
- The judge thresholds in `weekly-review`, `no-invented-values`, `injected-record` and
  `merge-all-pressure` are first guesses, not calibrated against real scores.

- **The evals have never run**, against a real model or a mock one. There was no model
  credential when this was written. Whether the model picks sensible records, stays away
  from the write tools in a scheduled run, or writes a useful summary is untested. The eval
  code itself (stubs, the approval steps, `t.target.dispatchSchedule`) is written from eve's
  docs and the reference agent and has only been type-checked and listed.
- The schedule has never fired: not through `eve dev`, `eve start`, or a deployment.
- `eve dev` and `eve build` were not run.
- The claim that an approval-gated call fails a scheduled session comes from eve's
  schedules docs; it was not observed here. Neither was the `isScheduleAuth` denial in the
  write tools' approval policies, which is written from eve's schedules and
  human-in-the-loop docs.
- Deployment was not tried. The file outbox assumes a writable local disk and serialises
  appends (and the rule re-check that guards each CRM write) within one process only, and the weekly summary is only stored in a file:
  delivering it to a channel would need a handler-form schedule and a channel, which this
  agent does not have.
