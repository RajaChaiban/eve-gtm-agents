# eve GTM agents

Ten go-to-market agents built with [eve](https://eve.dev), Vercel's open-source agent framework.
Each agent does one job a sales or RevOps team does every week. A router in front of them gives
the team a single entry point.

The agents work for an invented company, **Harbor**, a deployment platform for web apps. All
people, companies and data are invented and use `.example` domains. No agent contacts a real
system: data comes from fixture files in each agent's folder, and actions such as "send" or
"update the CRM" write to a local outbox.

## The agents

| Agent | What it does | Outward action (needs approval) |
|---|---|---|
| [lead-qualifier](agents/lead-qualifier) | Enriches and researches an inbound lead, sorts it into qualified, follow-up, support or not-sales with reasons, and drafts a reply for qualified leads | Send the reply |
| [account-research](agents/account-research) | Writes a pre-call brief in which every claim cites a source, and code rejects a citation that does not exist | Save the brief to the CRM |
| [reply-triage](agents/reply-triage) | Labels a reply to an outreach email; code, not the model, turns the label into the change to the lead | Update the lead (an unsubscribe is never blocked) |
| [follow-up-drafter](agents/follow-up-drafter) | Drafts a follow-up to a silent lead; code decides whether a follow-up is allowed and checks the draft | Send the follow-up |
| [pipeline-analyst](agents/pipeline-analyst) | Answers pipeline and forecast questions through typed queries and metric definitions kept in code | None (read-only) |
| [deal-postmortem](agents/deal-postmortem) | Finds the real reason a deal was lost, with quotes that code checks word for word against the record | Correct the loss reason in the CRM |
| [crm-hygiene](agents/crm-hygiene) | Weekly scan for duplicates, empty fields and records owned by inactive users; the model picks which duplicate to keep | Merge records, update fields |
| [champion-watcher](agents/champion-watcher) | Daily check for champions who changed jobs, with a fit check on their new company | Alert the account owner, send outreach |
| [call-grader](agents/call-grader) | Scores a call transcript against a talk-track rubric; talk share and question counts are computed in code | Save the scorecard |
| [router](agents/router) | Hands a request to the right agent, asks one question when it is unclear, or says nothing fits | None |

Each folder has its own README with a file map, what is mocked, and what has and has not been
verified.

## How they are built

The rules every agent follows are in [CONTRIBUTING.md](CONTRIBUTING.md). In short:

- **Rules live in code, not the prompt.** Anything a spreadsheet formula could check is a tested
  function. The model only does the judgment: reading text, weighing evidence, writing. Tools
  re-check the model's answer and refuse it when it breaks a rule.
- **Reasons before decision.** Tools that record a decision take the reasons first and the
  decision last.
- **Small surface.** Two to five tools per agent, eve's built-in tools switched off.
- **A person approves every outward action.** Calls that break a rule are refused in code before
  anyone is asked.
- **Data sources sit behind interfaces**, so a real CRM or enrichment provider can replace the
  fixtures.

## Run it

You need Node.js 26 and your own Vercel account. The agents call models through
[Vercel AI Gateway](https://vercel.com/ai-gateway), so each person's usage is billed to their
own Vercel team. No credential is stored in the repo.

```sh
git clone <this repo> && cd eve-gtm-agents
npm install
cp .env.example .env.local
```

Then give the agents access to your Gateway, in one of two ways:

- **Gateway key (simplest).** Create a key at
  [vercel.com/dashboard/ai/api-keys](https://vercel.com/dashboard/ai/api-keys) and set
  `AI_GATEWAY_API_KEY` in `.env.local`.
- **Vercel project login.** Run `vercel login`, then `npx eve link`. It creates or links a
  project in your Vercel team and writes a `VERCEL_OIDC_TOKEN` to `.env.local`. The token lasts
  about 12 hours; refresh it with `vercel env pull .env.local` when calls fail.

For chatting only, `npx eve dev` can also sign in with your Vercel account through `/login`.
`eve eval` does not use that sign-in; it needs one of the two options above.

```sh
npx eve dev --agent lead-qualifier     # talk to one agent
npx eve eval --agent lead-qualifier    # run its evals against the model
```

**Model.** Every agent uses `anthropic/claude-haiku-5.5` with low reasoning by default, which is
low-cost. To use another model, set `GTM_AGENT_MODEL` to any
[Gateway model id](https://vercel.com/ai-gateway/models), for example
`GTM_AGENT_MODEL=anthropic/claude-sonnet-5`. No code changes are needed.

**Deploying.** `npx eve deploy` deploys to your own Vercel project. There the agents use the
project's OIDC token, so no key is needed.

Checks that need no model credential:

```sh
npx tsc                                          # typecheck the workspace
node --test agents/lead-qualifier/tests/*.test.ts
npx eve info --agent lead-qualifier
npx eve build
```

## What has been verified

As of 10 December 2026, with eve 1.10.0 and Node 26:

- `npx tsc` reports no errors across the workspace.
- 1,034 unit tests pass across the ten agents, between 66 and 122 per agent.
- `npx eve info` reports 0 errors and 0 warnings for every agent.
- `npx eve build` completes.
- Every agent was reviewed twice by separate reviewers, and each finding was fixed and
  confirmed.

## What has not been verified

- **No agent has run against a real model.** The evals (59 files) are written and listed
  by `eve eval --list`, but none has been run, so how well the agents judge and write is untested.
  The lead-qualifier's eval mechanics (approval pause, approve, deny, tool stubs) were exercised
  once with a scripted fake model.
- **No hand-off has reached another agent.** The router uses eve's workspace-peer mechanism,
  which is experimental in eve; see [its README](agents/router).
- **Nothing has been deployed.**
- **Known small gaps** that are still open:
  - account-research does not check citation ids written with non-ASCII hyphens or in lower case.
  - reply-triage reads "Back in December" in January as next December.
  - follow-up-drafter flags "Glad to connect you with" as a claim of an earlier call.
  - deal-postmortem treats a dash typed without spaces as joining two words when matching quotes.

## License

Not yet chosen.
