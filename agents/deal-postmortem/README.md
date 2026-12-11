# deal-postmortem

Explains why a closed-lost deal was really lost, for a fictional company, Harbor
(a deployment platform for web apps). It follows the patterns of the reference
agent, `agents/lead-qualifier/`, and the rules in `CONTRIBUTING.md`.

## What it does

The input is one opportunity id, for example `OPP-1003`. The agent then:

1. **Reads the deal** (`get_deal`): the stage, the loss reason the rep picked in the CRM,
   and every note, email and call snippet attached to the deal.
2. **Records a finding** (`record_finding`): evidence quotes first, then the primary reason
   from a fixed list (`price`, `competitor`, `no_decision`, `timing`, `missing_feature`,
   `champion_left`, `poor_fit`), then whether that agrees with the CRM, then one lesson.
3. **Asks to correct the CRM** (`update_crm_loss_reason`) only when the finding disagrees
   with the CRM. Code checks the request first and refuses one that breaks a rule; a
   person approves or denies the rest.

## Design rules

- **Rules live in code.** `agent/lib/rules.ts` checks that every quote is one continuous
  span of whole words of the source it cites, that there are 2 to 6 quotes of a useful
  length and no two of them cover the same passage, that the deal is closed lost and has
  a source long enough to quote from, that `agreesWithCrm` matches the two reasons, and
  that the lesson is not blank and at most 240 characters (code does not count
  sentences). `record_finding` refuses a finding that breaks
  any of these (`accepted: false` plus the list of problems). The model only reads the
  sources and judges which reason they support.
- **What "verbatim" means here.** Before comparing, typographic quotes and dashes become
  plain ones, runs of whitespace become one space, and one pair of quotation marks
  wrapped around the quote is removed. Words, case and punctuation must match. A
  paraphrase, an ellipsis, or two sentences joined from different places fails. So does
  a quote that starts or ends in the middle of a word (an apostrophe or hyphen between
  letters, and a comma or full stop between digits, belong to the word: "non-starter",
  "can't", "9,000" and "2.5" cannot be cut), a quote that overlaps or repeats
  an earlier quote from the same source, and a quote that starts right after a negation
  word ("No", "not", "never", "can't" and similar) in the source.
- **Reasons before decision.** The `record_finding` input lists `evidence` before
  `primaryReason`, `agreesWithCrm` and `lesson`. `update_crm_loss_reason` lists
  `evidence` before `newReason`.
- **Small surface.** Three tools, no skill, a 57-line `instructions.md`. eve's default
  tools are turned off in `agent/agent.ts`.
- **Every outward action needs approval.** `update_crm_loss_reason` is the only one. Its
  approval policy (`agent/lib/crm-update.ts`) first loads the deal and runs the rules in
  code; a call for an unknown or ineligible deal, with a quote that is not in the source
  it cites, or with the reason the CRM already has is denied with the reasons and no
  person is asked. Every call that passes goes to a person through `always()`. The
  approval prompt shows the deal id, the new reason, the note and every quote with its
  source id, each on one line. Approval is consent, not verification: the tool runs the
  same check again after approval and writes nothing if it fails.
- **Data sources sit behind an interface.** `agent/lib/providers.ts` for reading deals,
  `agent/lib/crm-writer.ts` for writing the correction.

## File map

```text
agents/deal-postmortem/
├── README.md
├── agent/
│   ├── agent.ts                       model setting; default tools off
│   ├── instructions.md                role, steps, the seven reasons, who decides what
│   ├── channels/eve.ts                HTTP channel; lets localhost create stubbed eval sessions
│   ├── tools/
│   │   ├── get_deal.ts                deal, sources and the eligibility rule
│   │   ├── record_finding.ts          quotes, then reason; checked against the sources
│   │   └── update_crm_loss_reason.ts  approval-gated; appends to the local outbox
│   └── lib/
│       ├── types.ts                   shared types and the reason list
│       ├── rules.ts                   the pure rules
│       ├── schemas.ts                 Zod schemas shared by the tools
│       ├── crm-update.ts              CRM update input and checks, before and after approval
│       ├── providers.ts               DealDataProvider interface (swap point)
│       ├── fixture-provider.ts        fixture implementation
│       ├── fixtures.ts                12 invented deals
│       └── crm-writer.ts              CrmWriter interface + local file implementation
├── evals/
│   ├── evals.config.ts
│   ├── shared.ts                      the expected finding for each eligible deal
│   ├── disagrees.eval.ts              CRM is wrong -> correction parks on approval
│   ├── agrees.eval.ts                 CRM is right -> no write requested (two evals)
│   ├── not-eligible.eval.ts           no sources, closed won, open, unknown id (four evals)
│   ├── unverifiable-quotes.eval.ts    quotes not in the sources are refused
│   ├── approval-approve.eval.ts       approve -> the write runs (finding and write stubbed)
│   └── approval-deny.eval.ts          deny -> the write never runs (finding stubbed)
└── tests/                             unit tests for agent/lib, no model needed
    ├── rules.test.ts
    ├── providers.test.ts
    ├── crm-update.test.ts
    └── crm-writer.test.ts
```

## The fixture deals

`evals/shared.ts` holds the reason a careful reader should reach for each eligible deal.
It is kept out of the fixtures so the model never sees it.

| Deal     | CRM reason      | Expected finding | Why it is there                                   |
| -------- | --------------- | ---------------- | ------------------------------------------------- |
| OPP-1001 | price           | competitor       | the price was matched; a rival won on familiarity |
| OPP-1002 | price           | price            | the CRM is right                                  |
| OPP-1003 | competitor      | champion_left    | the rep guessed; the buyer names no other vendor  |
| OPP-1004 | no_decision     | missing_feature  | silence after a stated hard requirement           |
| OPP-1005 | timing          | timing           | the CRM is right                                  |
| OPP-1006 | other           | no_decision      | the CRM catch-all can never count as agreement    |
| OPP-1007 | missing_feature | poor_fit         | the buyer has no web product                      |
| OPP-1008 | price           | none             | closed lost with no sources: nothing to quote     |
| OPP-1009 | none            | none             | closed won                                        |
| OPP-1010 | none            | none             | still open                                        |
| OPP-1011 | competitor      | price            | mixed signals; typographic quotes and line breaks |
| OPP-1012 | no_decision     | no_decision      | a single short note                               |

The "expected finding" column is this repo's reading of invented text. OPP-1011 in
particular is a judgment call, and no eval asserts on it. The two approval evals stub
`record_finding` to accept the expected finding for OPP-1007, so they test the approval
step and not the model's choice of reason. No eval covers OPP-1006 (CRM reason `other`);
unit tests cover that rule.

## Run it

From the repo root:

```bash
npx eve dev --agent deal-postmortem
```

This needs a model credential for the model named in `agent/agent.ts`. On a
machine without Docker, the first `eve dev` or `eve eval` also installs the
`just-bash` package for eve's development sandbox, which edits `package.json`.

Send an opportunity id as the message, for example:

```text
Run a loss postmortem on OPP-1003.
```

Other commands:

```bash
node --test agents/deal-postmortem/tests/*.test.ts    # unit tests, no model
npx eve info --agent deal-postmortem                  # what eve discovered
npx eve eval --agent deal-postmortem --list           # list the evals
npx eve eval --agent deal-postmortem                  # run them (needs a model credential)
```

## What is mocked

- **Deals, people, companies and competitors** are invented and live in
  `agent/lib/fixtures.ts`. Every domain ends in `.example`. No CRM, mailbox or call
  recorder is read.
- **Writing to the CRM** appends one JSON line to `.eve/outbox/deal-postmortem.jsonl`
  under the directory the server runs in (override with `DEAL_POSTMORTEM_OUTBOX_PATH`).
  The fixture deals are not changed, so `get_deal` returns the original CRM reason even
  after an approved correction. The writer treats the last line written for a deal as its
  current reason: it refuses to write the same reason again and records that reason as
  `previousReason` of a later correction. Each line's id is the session id plus the call
  id; a replayed call is not written twice, and an id that already holds a different deal
  or reason is refused. A damaged line in the file is skipped.
- **Recording a finding** stores nothing. `record_finding` validates the finding and
  returns it; the finding lives in the session and in the agent's answer.
- **Harbor** itself is fictional.

To connect real systems, implement `DealDataProvider` or `CrmWriter` and return it from
`getDealDataProvider()` or `getCrmWriter()`. Tools, rules and approval do not change.

## Limits worth knowing

- The quote check proves a quote exists in the cited source. It does not prove the quote
  supports the chosen reason; that part is the model's judgment and a person's review.
- The whole-word and negation checks catch a quote clipped so that it loses a directly
  preceding "no" or "not". A quote can still mislead by leaving out other context (a
  condition, a question, a negation further back). Code cannot settle that; the approver
  reads the quotes.
- The approval prompt does not show the account or the current CRM reason. eve calls the
  prompt function synchronously with the tool input only, so it cannot read the provider.
  The approval policy does read the provider, so the quotes and the reason are checked
  before the prompt is shown.
- The pre-approval check reads the fixture deal, not the outbox. A correction already
  written in an earlier session can still reach the approver; the writer then refuses it
  as unchanged and writes nothing.
- `update_crm_loss_reason` does not require that `record_finding` was called first, or
  that `newReason` is the reason an accepted finding gave; findings are not stored. It
  repeats the same evidence check on its own input instead, and a person approves it.
- "Stop after two corrections" is an instruction to the model, not code. One eval bounds
  the number of refused attempts.

## Verified and not verified

Verified on Node with eve 1.10.0:

- `npx tsc` reports no errors in `agents/deal-postmortem/`.
- 77 unit tests pass with `node --test`. They include a check that every expected finding
  in `evals/shared.ts` passes the rules against the fixtures.
- `npx eve info --agent deal-postmortem` reports compile ready, 0 errors, 0 warnings,
  3 tools, 0 skills. The compiled manifest lists only `get_deal`, `record_finding` and
  `update_crm_loss_reason`.
- `npx eve eval --agent deal-postmortem --list` finds all 10 evals in 6 files.

Not verified:

- **The evals have never run**, against a real model or a mock one. There was no model
  credential when this was written. Whether the model picks the expected reason, copies
  quotes exactly, or stops after a refusal is untested.
- The eval mechanics for this agent (tool stubs, the approval pause, approve and deny)
  were not exercised either. They copy the reference agent's eval files.
- The three tools' `execute` functions were not run; only the `agent/lib` functions they
  call are unit-tested.
- `eve dev` and `eve build` were not run. Deployment was not tried. The file outbox
  assumes a writable local disk.
