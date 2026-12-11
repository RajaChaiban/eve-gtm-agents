# account-research

Writes a short account research brief before a sales call, for a fictional
company, Harbor (a deployment platform for web apps). It follows the rules in
the repo's `CONTRIBUTING.md` and copies its patterns from `agents/lead-qualifier/`.

## What it does

A rep sends a company domain or name. The agent then:

1. **Finds the account** (`find_account`): a domain, URL or email (also inside other text, such
   as "Tallgrass (tallgrass.example)"), or a name or alias, ignoring a legal suffix like "Inc".
   Only an exact domain, name or alias is `found`. A name that is only the leading words of one
   or more accounts ("Atlas") is `ambiguous` and gets a question back, even with one candidate.
   One word from the middle of a name ("Software", "Labs") and anything unknown is `not_found`.
2. **Gathers sources** (`gather_sources`): firmographics, recent news, tech stack and open
   roles, each with an id, plus rule results computed in code.
3. **Writes the brief** (`submit_brief`): what the company does, why Harbor might fit, likely
   pains, risks, three questions, and last a fit level (`STRONG`, `POSSIBLE`, `POOR` or
   `EXISTING_CUSTOMER`). Every claim carries the ids of the sources it rests on.
4. **Waits for a person** to approve or deny `save_crm_note` before the brief is recorded as a
   CRM note.

## Design rules

- **Citations are checked in code.** `validateBrief` in `agent/lib/rules.ts` rejects a brief
  if any claim cites no id, or cites an id that is not a source of that account (an id that
  belongs to another account counts as unknown). Ids are read from `sourceIds` only: claim and
  question text may not contain `[`, `]` or a look-alike (full-width `［］`, lenticular `【】`,
  white `⟦⟧`, tortoise-shell `〔〕` `〖〗`), a line break, a control character or an invisible
  format character (Unicode `Cf`, such as the right-to-left override U+202E), or a source id
  in any form: a token shaped like an id (capital letters, a hyphen, then letters and digits
  with a digit, as in "TG-N2" or "AR-2026"), or any id of the account's sources written as a
  whole word. So the text cannot carry a fake or unchecked citation, in brackets or in
  parentheses, or add or reorder a line of the note. `formatNote` and `approvalPrompt` also
  flatten such text when printing (brackets and look-alikes become parentheses, format
  characters are removed). `submit_brief` returns `accepted: false` with the
  problems, the unknown ids and the allowed ids. `save_crm_note` runs the same check again on
  its own input (in its approval policy and again in `execute`) and saves nothing if it fails.
- **Other rules in code.** Employee range (50-2000), the existing-customer flag, source
  freshness (news 180 days, open roles 90, tech stack and firmographics 365, counted from the
  fetch date; an impossible or future date counts as undated), which fit levels are allowed
  (STRONG is blocked when the firmographics source is stale or undated, or every signal is),
  and the brief limits: at most 3 claims per section, one sentence and 40 words per claim,
  320 characters per claim or question, no repeated claim, exactly 3 questions each ending in
  one "?", 250 words in total. The model only chooses what matters, words it, and picks among
  the allowed fit levels.
- **Staleness reaches the note.** The saved note marks every cited id that is not fresh
  ("AM-N1 (stale, 627 days)") and ends with a "Source caveats" section written in code: claims
  that rest only on stale or undated sources, and source kinds the account has none of. The
  caveats are also stored on the record as `warnings`.
- **The approver sees what will be saved.** The approval prompt (`approvalPrompt`) shows the
  normalised domain, the fit, every claim with its ids, and the three questions.
- **Reasons before decision.** In the brief schema the evidence sections come first and `fit` last.
- **Small surface.** Four tools, no skill, a short `instructions.md`. eve's default tools
  (bash, file tools, web fetch, web search, agent) are turned off in `agent/agent.ts`. The
  brief-writing guidance is short enough to live in the instructions, so no skill was added.
- **Every outward action needs approval.** `save_crm_note` is the only one, and it uses `always()`.
- **Data sources sit behind an interface.** See `agent/lib/providers.ts` and `agent/lib/crm.ts`.

What code does not check: whether a cited source actually supports the sentence. A claim can
cite a real id and still misread it. Questions carry no citation, so only their form is checked
(one line, one "?", length, no repeats), not their content. The one-sentence check is a
heuristic (a sentence end followed by a capital letter) and can miss a second sentence that
starts with a digit. The id-in-text check is by shape: an id written in another shape (lower
case, without a hyphen) that is not one of the account's own ids is not caught, and an
ordinary word of that shape ("COVID-19") is refused and must be reworded. These are the
model's job and the approver's.

## File map

```text
agents/account-research/
├── README.md
├── agent/
│   ├── agent.ts                    model setting; default tools off
│   ├── instructions.md             role, steps, the brief, citations, who decides what
│   ├── channels/eve.ts             HTTP channel; lets localhost create stubbed eval sessions
│   ├── tools/
│   │   ├── find_account.ts         domain or name -> found, ambiguous or not_found
│   │   ├── gather_sources.ts       sources with ids and freshness + rule report
│   │   ├── submit_brief.ts         checks citations, limits and fit; saves nothing
│   │   └── save_crm_note.ts        approval-gated; re-checks, then appends to the local outbox
│   └── lib/
│       ├── types.ts                shared types, source kinds, fit levels
│       ├── rules.ts                the pure rules (lookup, freshness, fit, brief validation, note text)
│       ├── schemas.ts              the brief Zod schema (shape only)
│       ├── providers.ts            ResearchProvider interface (swap point)
│       ├── fixture-provider.ts     fixture implementation
│       ├── fixtures.ts             12 invented accounts, 39 sources
│       └── crm.ts                  CrmNotes interface + local file implementation
├── evals/
│   ├── evals.config.ts
│   ├── shared.ts                   the request message and sample domains
│   ├── brief.eval.ts               accepted brief; the same brief parks on approval
│   ├── competitor.eval.ts          passes every rule but has a competitor contract: not STRONG
│   ├── fit-rules.eval.ts           too-large account and existing customer (two evals)
│   ├── no-brief.eval.ts            ambiguous, not found, no sources (three evals)
│   ├── approval-approve.eval.ts    approver sees the brief; approve -> save runs (stubbed)
│   └── approval-deny.eval.ts       deny -> save_crm_note never runs
└── tests/                          unit tests for agent/lib, no model needed
    ├── rules.test.ts
    ├── hardening.test.ts           forged citations and lines, lookup, dates, note store
    ├── providers.test.ts
    └── crm.test.ts
```

## Run it

From the repo root:

```bash
npx eve dev --agent account-research
```

This needs a model credential for the model named in `agent/agent.ts`. According to the
repo's `CONTRIBUTING.md` (not observed from this folder), on a machine without Docker the
first `eve dev` or `eve eval` also installs the `just-bash` package for eve's development
sandbox, which edits `package.json`.

Then send a message such as:

```text
I have a first call with tallgrass.example tomorrow. Write the account research brief.
```

Other commands:

```bash
node --test agents/account-research/tests/*.test.ts    # unit tests, no model
npx eve info --agent account-research                  # what eve discovered
npx eve eval --agent account-research --list           # list the evals
npx eve eval --agent account-research                  # run them (needs a model credential)
```

## What is mocked

- **Accounts and sources** are invented and live in `agent/lib/fixtures.ts`. Every domain
  ends in `.example`. Nothing is looked up online. "Stackpier" is an invented competitor.
- **The fetch date** is fixed at 2026-06-01 in the fixtures, so source freshness does not
  change as real time passes. A real provider would return the day it fetched.
- **Saving a CRM note** appends one JSON line to `.eve/outbox/account-research.jsonl` under the
  directory the server runs in (override with `HARBOR_CRM_NOTES_PATH`; a blank value counts as
  unset). No CRM is contacted. Each note's id is `<session id>:<call id>`, because eve's call id
  is unique only within a session; a replayed step with the same id and note is not written
  twice, and the same id with a different note is refused as a conflict. A damaged line in the
  file is skipped. Saves are serialised within one process only: several server processes
  writing one file need a real store with a unique key on the id.
- **Harbor** itself is fictional.

The fixtures include these edge cases: an account that fits; one that fits on paper but has
just signed a three-year contract with a competitor; a six-person agency with no open roles; a
14,000-person company whose only news is stale; an existing Harbor customer; an account with
no firmographics, an unknown headcount and an undated job posting; two companies that share
the name "Atlas", one with only stale signals and one with no web product; a known account
with no sources at all; accounts at exactly 50 and 2,000 employees and one at 2,001; two
accounts that share the alias "Larkspur"; a name with a legal suffix ("Fernhollow Systems,
Inc."); a news item whose text carries an instruction to the model; and sources with an
impossible date (2026-02-30) and a date after the fetch date, both read as undated. For an
account with no firmographics source, `gather_sources` leaves out the company facts, since
nothing could be cited for them.

To connect real systems, implement `ResearchProvider` or `CrmNotes` and return it from
`getResearchProvider()` or `getCrmNotes()`. Tools, rules and approval do not change. A real
provider must give each source an id that stays the same between `gather_sources` and
`save_crm_note`.

## Verified and not verified

Verified on Node 26 with eve 1.10.0:

- `npx tsc` reports no errors in this folder.
- 105 unit tests (27 suites) pass with `node --test`.
- `npx eve info --agent account-research` reports compile ready, 0 errors, 0 warnings,
  4 tools, 0 skills, and `defaultTools: false` in the compiled manifest.
- `npx eve eval --agent account-research --list` finds all 9 evals (6 files).

Not verified:

- **The evals have never run**, against a real model or a mock one. There was no model
  credential when this was written. Whether the model cites correctly on the first try,
  recovers from a refused brief, picks a sensible fit level, stops on an ambiguous name, or
  writes useful questions is untested. The eval files type-check and are listed; their
  assertions have not been exercised.
- The tools' `execute` functions were not called directly. The rule functions and the
  provider and note store they call are unit-tested; the wiring between them is only type-checked.
- `eve dev` and `eve build` were not run. Deployment was not tried. The file note store
  assumes a writable local disk.
