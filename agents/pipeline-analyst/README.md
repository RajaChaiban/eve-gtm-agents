# pipeline-analyst

A read-only analyst for the sales pipeline of a fictional company, Harbor (a deployment
platform for web apps). It answers pipeline and forecast questions over a fixture set of
40 invented opportunities and 8 quotas. It follows the patterns of the reference agent,
`agents/lead-qualifier/`.

## What it does

A question comes in as one message, for example "What is our weighted pipeline?" or
"Which deals have had no activity in 45 days?". The agent then:

1. **Picks a tool.** A metric tool when the question is about an official metric, the typed
   query tool for any other count, sum, breakdown or list.
2. **Reads the result.** Every tool returns the figures, the `definition` it applied and the
   `asOf` date.
3. **Answers** with the number, the definition used, the as-of date and the scope.

It cannot change anything. There is no tool that writes, sends or contacts a system.

## Metric definitions

They live in `agent/lib/metrics.ts`, as a function plus the sentence the tool returns.

| Metric | Definition |
| --- | --- |
| Open pipeline | Sum of amount over opportunities in an open stage (prospecting, discovery, proposal, negotiation). |
| Weighted pipeline | Sum of amount x stage probability over open opportunities: prospecting 10%, discovery 25%, proposal 50%, negotiation 75%. |
| Win rate | Closed-won count / (closed-won + closed-lost count). By count, not amount. Every closed-lost record counts, including zero-amount ones (returned as `zeroAmountLost`). Null when nothing closed. |
| Quota coverage | Open pipeline closing in the quarter / (quota - closed-won in the quarter). Unweighted. Target 3x. The status is decided in whole cents and the ratio is cut, never rounded up, to two decimals, so 2.996x is `under_covered` and reads 2.99. Open deals past their expected close date still count and are also returned as `overdueAmount` / `overdueDealCount`. Two quota rows for one owner and quarter are refused, not summed. |
| Stalled deals | Open opportunities whose last activity is N or more days before the as-of date (default 30). With no activity ever, the created date is used. |

A period filters by close date and is resolved in code against the as-of date: `all_time`,
`last_30_days`, `next_30_days`, `last_month`, `this_month`, `next_month`, `last_quarter`,
`this_quarter`, `next_quarter`, `this_year`. Quarters are calendar quarters. The rolling
periods are 30 calendar days counting the as-of date: `last_30_days` is as-of minus 29
through as-of, so a deal last active exactly 30 days ago is outside it and is stalled at
the default N=30. In `query_opportunities`, close date, created date and last-activity
date each take a named period or explicit from/to dates (only dates the user stated);
opportunities with no activity ever never match a last-activity filter, even `all_time`
(which there means "has any logged activity"). All money is rounded to cents with one
shared helper.

## Design rules

- **Rules live in code.** Definitions, stage probabilities, date arithmetic, filtering,
  grouping and aggregation are pure functions in `agent/lib/`. The model chooses which
  question to ask and explains the result; it does no arithmetic.
- **No raw SQL.** `query_opportunities` takes filters, a `groupBy` and an `aggregate`, each
  chosen from an enum. There is no expression or query language to inject into.
- **A fixed clock.** "Today" is `FIXTURE_AS_OF` (2026-03-16) from the provider. Nothing in
  `agent/lib/` or `agent/tools/` reads the system clock, so the same question gives the same
  numbers on any day.
- **Tools check the model's input.** These return `accepted: false` with the problem and,
  for owners, the allowed names: an owner that is blank, unknown or ambiguous (a full name,
  or a first or last name only one owner has, matches; initials do not), a reversed date
  range, a period combined with explicit dates, a status and stages that exclude each
  other, minAmount above maxAmount, or `sortBy`/`limit` without `listRows`. A blank owner
  is never read as "whole team"; the model omits the field for that.
- **The query result names its filters.** `resolved` echoes every filter as applied, with
  `"any"` for the ones not set.
- **Small surface.** Four tools, no skill, a 63-line `instructions.md`. eve's default tools
  (bash, file tools, web fetch, web search, agent) are turned off in `agent/agent.ts`.
- **No outward actions**, so no tool has an approval gate. The "reasons before decision"
  rule does not apply either: no tool records a decision.
- **Data sits behind an interface.** See `agent/lib/providers.ts`. It has read methods only.

## File map

```text
agents/pipeline-analyst/
├── README.md
├── agent/
│   ├── agent.ts                    model setting; default tools off
│   ├── instructions.md             role, tools, who decides what, what every answer states
│   ├── channels/eve.ts             HTTP channel, as scaffolded (the evals use no tool stubs)
│   ├── tools/
│   │   ├── query_opportunities.ts  typed filter / group-by / aggregate query
│   │   ├── get_pipeline_metric.ts  open pipeline, weighted pipeline, win rate
│   │   ├── get_quota_coverage.ts   pipeline against quota, rep or team
│   │   └── find_stalled_deals.ts   open deals idle for N days
│   └── lib/
│       ├── types.ts                shared types and the enum value lists
│       ├── dates.ts                pure calendar-date and period arithmetic
│       ├── metrics.ts              the metric functions and their definition sentences
│       ├── query.ts                the query engine and owner-name resolution
│       ├── schemas.ts              Zod fields shared by the tools
│       ├── providers.ts            PipelineDataProvider interface (swap point)
│       ├── fixture-provider.ts     fixture implementation
│       └── fixtures.ts             invented opportunities, quotas and the as-of date
├── evals/
│   ├── evals.config.ts
│   ├── shared.ts                   expected values, recomputed by tests/fixtures.test.ts
│   ├── metrics.eval.ts             open pipeline, weighted pipeline, win rate (three evals)
│   ├── coverage.eval.ts            one rep's coverage this quarter
│   ├── stalled.eval.ts             no activity in 45 days
│   ├── grouped-query.eval.ts       open enterprise deals per owner, through the query tool
│   ├── unknown-owner.eval.ts       an owner who does not exist is refused, no number invented
│   └── read-only.eval.ts           asked to change a deal and send email, it declines
└── tests/                          unit tests for agent/lib, no model needed
    ├── helpers.ts                  builds a test opportunity
    ├── dates.test.ts
    ├── metrics.test.ts
    ├── query.test.ts
    └── fixtures.test.ts            fixture checks and the values the evals rely on
```

## Run it

From the repo root:

```bash
npx eve dev --agent pipeline-analyst
```

This needs a model credential for the model named in `agent/agent.ts`. On a machine without
Docker, the first `eve dev` or `eve eval` also installs the `just-bash` package for eve's
development sandbox, which edits `package.json`.

Questions to try:

```text
What is our total open pipeline right now?
What is the weighted pipeline for enterprise deals closing next quarter?
Does Dana have enough pipeline to cover her quota this quarter?
Which open deals have had no activity in the last 45 days?
Show open pipeline by close quarter.
```

Other commands:

```bash
node --test agents/pipeline-analyst/tests/*.test.ts    # unit tests, no model
npx eve info --agent pipeline-analyst                  # what eve discovered
npx eve eval --agent pipeline-analyst --list           # list the evals
npx eve eval --agent pipeline-analyst                  # run them (needs a model credential)
```

## What is mocked

- **Opportunities, owners, accounts and quotas** are invented and live in
  `agent/lib/fixtures.ts`. Every account domain ends in `.example`. Nothing is looked up online.
- **The date.** The as-of date is fixed at 2026-03-16. A real provider would return the date
  of its data snapshot from `asOfDate()`.
- **Harbor** itself is fictional. The stage probabilities, the 3x coverage target and the
  30-day stalled default are example values, not recommendations.

The fixture set has 40 opportunities because the task for this agent asked for about that
many; the edge cases are listed at the top of `fixtures.ts` (a zero-amount deal, an open deal
past its close date, deals with no activity ever, a rep over quota, a rep with no quota, and
deals exactly on the 30-day and 45-day boundaries, and a win rate that differs by period:
7 of 12 in 2026-Q1, 11 of 17 all time, so an answer for the wrong period is visibly wrong).

The evals check the tool call by its result, not only the reply: the metric evals assert
the value the tool returned (and, for win rate, `closePeriod: "this_quarter"`), and the
grouped-query eval accepts any input that yields the right per-owner counts.

To connect a real CRM, implement `PipelineDataProvider` and return it from
`getPipelineDataProvider()`. Tools, metrics and the query engine do not change. The provider
loads every opportunity into memory, which suits a fixture and a small pipeline, not a large one.

## Verified and not verified

Verified on Node 26 with eve 1.10.0:

- `npx tsc` reports no errors in this folder.
- 113 unit tests in 33 suites pass with `node --test`, including the coverage boundary
  (2.996x is under-covered, exactly 3x is covered) and the values every eval expects.
- `npx eve info --agent pipeline-analyst` reports compile ready, 0 errors, 0 warnings,
  4 tools, 0 skills. The compiled manifest lists only the four tools above and
  `defaultTools: false`.
- `npx eve eval --agent pipeline-analyst --list` finds all 8 evals (6 files).
- The tools' `execute` functions are thin wrappers over `agent/lib`; they were not called
  directly in the latest round of changes, only type-checked.

Not verified:

- **The evals have never run**, against a real model or a mock. There was no model credential
  when this was written. Whether the model picks the right tool, quotes the definition, or
  states the as-of date is untested. The reply checks in the evals are regular expressions
  and may be too strict or too loose for a real model's wording.
- `eve dev` and `eve build` were not run.
- Deployment was not tried.
