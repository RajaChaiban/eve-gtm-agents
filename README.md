# eve GTM agents

Ten go-to-market agents built with [eve](https://eve.dev), Vercel's open-source agent framework.
Each one does a single job that a sales or RevOps team does every week. A router in front gives
the team one place to ask.

The agents work for an invented company, **Harbor**, which sells a deployment platform for web
apps. All people, companies and data are invented. No agent touches a real system: data comes
from fixture files, and actions such as "send" or "update the CRM" are written to a local outbox.

## Contents

- [How to read the diagrams](#how-to-read-the-diagrams)
- [The team at a glance](#the-team-at-a-glance)
- [How every agent works](#how-every-agent-works)
- The agents: [lead-qualifier](#1-lead-qualifier) ·
  [account-research](#2-account-research) · [reply-triage](#3-reply-triage) ·
  [follow-up-drafter](#4-follow-up-drafter) · [champion-watcher](#5-champion-watcher) ·
  [pipeline-analyst](#6-pipeline-analyst) · [deal-postmortem](#7-deal-postmortem) ·
  [call-grader](#8-call-grader) · [crm-hygiene](#9-crm-hygiene) · [router](#10-router)
- [Run it with your own Vercel account](#run-it-with-your-own-vercel-account)
- [What has and has not been verified](#what-has-and-has-not-been-verified)

## How to read the diagrams

Every diagram uses the same four colours:

| Colour | Meaning |
|---|---|
| 🟦 Blue | **Code.** A tool that loads data or checks a rule. Same input, same answer, every time. |
| 🟪 Purple | **The model.** Reading text, weighing evidence, writing. |
| 🟨 Amber | **A person.** Approves or denies before anything leaves the building. |
| 🟩 Green | **The action.** Sent, saved or changed, after approval. |

Grey boxes are where the agent stops and reports back.

## The team at a glance

Ask the router, and it hands the request to the agent that does that job.

```mermaid
flowchart LR
    U(["Seller, manager<br/>or RevOps"]) --> R["router"]

    subgraph S1["Find and qualify"]
        LQ["lead-qualifier"]
        AR["account-research"]
    end
    subgraph S2["Work the conversation"]
        RT["reply-triage"]
        FU["follow-up-drafter"]
        CW["champion-watcher"]
    end
    subgraph S3["Pipeline and deals"]
        PA["pipeline-analyst"]
        DP["deal-postmortem"]
    end
    subgraph S4["Coach and clean up"]
        CG["call-grader"]
        CH["crm-hygiene"]
    end

    R --> S1
    R --> S2
    R --> S3
    R --> S4
```

| # | Agent | Job | Needs approval for |
|---|---|---|---|
| 1 | [lead-qualifier](agents/lead-qualifier) | Sort an inbound lead and draft a reply | Sending the reply, logging it to the CRM |
| 2 | [account-research](agents/account-research) | Write a brief before a sales call | Saving it to the CRM |
| 3 | [reply-triage](agents/reply-triage) | Label a reply to an outreach email | Updating the lead |
| 4 | [follow-up-drafter](agents/follow-up-drafter) | Follow up with a lead who went quiet | Sending the follow-up |
| 5 | [champion-watcher](agents/champion-watcher) | Spot champions who changed jobs (daily) | Alerting the owner, outreach |
| 6 | [pipeline-analyst](agents/pipeline-analyst) | Answer pipeline and forecast questions | Nothing, it only reads |
| 7 | [deal-postmortem](agents/deal-postmortem) | Find why a deal was really lost | Correcting the CRM |
| 8 | [call-grader](agents/call-grader) | Score a sales call against a talk track | Saving the scorecard |
| 9 | [crm-hygiene](agents/crm-hygiene) | Find duplicates and gaps in the CRM (weekly) | Merging and fixing records |
| 10 | [router](agents/router) | Send each request to the right agent | Nothing |

## How every agent works

All ten follow the same loop. The model only does the parts that need judgment. Code checks its
answer, and a person approves before anything happens.

```mermaid
flowchart TD
    A["Request"] --> B["Tools load the facts<br/>rules computed in code"]
    B --> C["Model judges<br/>reasons first, decision last"]
    C --> D["Tool re-checks<br/>the model's answer"]
    D -- "breaks a rule" --> C
    D -- "passes" --> E{{"Person<br/>approves?"}}
    E -- "yes" --> F["Action<br/>written to the outbox"]
    E -- "no" --> G["Stop, report back"]

    classDef code fill:#dbeafe,stroke:#2563eb,color:#1e3a8a
    classDef model fill:#ede9fe,stroke:#7c3aed,color:#4c1d95
    classDef human fill:#fef3c7,stroke:#d97706,color:#78350f
    classDef act fill:#dcfce7,stroke:#16a34a,color:#14532d
    classDef stop fill:#f3f4f6,stroke:#6b7280,color:#111827
    class B,D code
    class C model
    class E human
    class F act
    class A,G stop
```

---

## 1. lead-qualifier

**In one line:** reads a contact-sales form, decides what kind of lead it is, and drafts a reply
for the good ones.

**Use it when** a new form comes in and you want it sorted into *qualified*, *follow up*,
*support* or *not sales*.

```mermaid
flowchart TD
    A["Contact-sales form"] --> B["enrich_lead<br/>size, company email,<br/>existing customer"]
    B -- "company found" --> C["research_company"]
    B -- "no company" --> D
    C --> D["Model picks a category<br/>reasons first"]
    D --> E["record_qualification<br/>refuses a category<br/>the rules don't allow"]
    E -- "refused" --> D
    E -- "qualified" --> F["Model drafts a reply"]
    E -- "follow up, support,<br/>not sales" --> S["Hand-off noted,<br/>no email"]
    F --> G{{"Person<br/>approves?"}}
    G -- "yes" --> H["send_email"]

    classDef code fill:#dbeafe,stroke:#2563eb,color:#1e3a8a
    classDef model fill:#ede9fe,stroke:#7c3aed,color:#4c1d95
    classDef human fill:#fef3c7,stroke:#d97706,color:#78350f
    classDef act fill:#dcfce7,stroke:#16a34a,color:#14532d
    classDef stop fill:#f3f4f6,stroke:#6b7280,color:#111827
    class B,C,E code
    class D,F model
    class G human
    class H act
    class A,S stop
```

**Good to know:** code refuses an email that breaks a rule before a person is even asked, and
only one reply per lead is allowed. This is the reference agent; the others follow its layout.

## 2. account-research

**In one line:** writes a short brief before a sales call, where every claim points to a source.

**Use it when** you have a call coming up and want to know what the company does, why Harbor
might fit, and what to ask.

```mermaid
flowchart TD
    A["Company name<br/>or domain"] --> B["find_account"]
    B -- "not found or<br/>more than one" --> S["Ask the rep<br/>or stop"]
    B -- "found" --> C["gather_sources"]
    C --> D["Model writes the brief<br/>each claim cites a source"]
    D --> E["submit_brief<br/>rejects sources<br/>that don't exist"]
    E -- "problems" --> D
    E -- "accepted" --> G{{"Person<br/>approves?"}}
    G -- "yes" --> H["save_crm_note"]

    classDef code fill:#dbeafe,stroke:#2563eb,color:#1e3a8a
    classDef model fill:#ede9fe,stroke:#7c3aed,color:#4c1d95
    classDef human fill:#fef3c7,stroke:#d97706,color:#78350f
    classDef act fill:#dcfce7,stroke:#16a34a,color:#14532d
    classDef stop fill:#f3f4f6,stroke:#6b7280,color:#111827
    class B,C,E code
    class D model
    class G human
    class H act
    class A,S stop
```

**Good to know:** it never researches a different company when the one asked for isn't found.

## 3. reply-triage

**In one line:** labels a reply to an outreach email, and code turns the label into the right
change to the lead.

**Use it when** a prospect answers a sequence: interested, not now, not interested, out of
office, wrong person or unsubscribe.

```mermaid
flowchart TD
    A["Email reply"] --> B["Model picks a label<br/>reasons first"]
    B --> C["label_reply<br/>works out the change:<br/>status, pause, resume date"]
    C -- "unsubscribe" --> U["Do-not-contact set<br/>at once"]
    C -- "any other label" --> G{{"Person<br/>approves?"}}
    G -- "yes" --> H["apply_lead_update"]

    classDef code fill:#dbeafe,stroke:#2563eb,color:#1e3a8a
    classDef model fill:#ede9fe,stroke:#7c3aed,color:#4c1d95
    classDef human fill:#fef3c7,stroke:#d97706,color:#78350f
    classDef act fill:#dcfce7,stroke:#16a34a,color:#14532d
    classDef stop fill:#f3f4f6,stroke:#6b7280,color:#111827
    class C code
    class B model
    class G human
    class H,U act
    class A stop
```

**Good to know:** an unsubscribe never waits for approval, and a denial can't undo it. Text
quoted from Harbor's own earlier email is ignored when choosing the label.

## 4. follow-up-drafter

**In one line:** drafts a follow-up to a lead who went quiet, but only when a follow-up is
allowed.

**Use it when** a lead hasn't answered and you want a follow-up that adds something new instead
of repeating the last email.

```mermaid
flowchart TD
    A["Quiet lead's<br/>email address"] --> B["check_follow_up<br/>allowed yet?<br/>which number?"]
    B -- "not allowed" --> S["Stop, list<br/>the blockers"]
    B -- "allowed" --> C["Model reads the thread,<br/>writes something new"]
    C --> D["check_draft<br/>copied lines,<br/>invented meetings"]
    D -- "problems" --> C
    D -- "accepted" --> G{{"Person<br/>approves?"}}
    G -- "yes" --> H["send_follow_up"]

    classDef code fill:#dbeafe,stroke:#2563eb,color:#1e3a8a
    classDef model fill:#ede9fe,stroke:#7c3aed,color:#4c1d95
    classDef human fill:#fef3c7,stroke:#d97706,color:#78350f
    classDef act fill:#dcfce7,stroke:#16a34a,color:#14532d
    classDef stop fill:#f3f4f6,stroke:#6b7280,color:#111827
    class B,D code
    class C model
    class G human
    class H act
    class A,S stop
```

**Good to know:** it uses only what is in the thread. It never invents a call, a price or a
customer name, even when asked to.

## 5. champion-watcher

**In one line:** checks every day for people who backed Harbor and then changed jobs.

**Use it when** you want a warm way into a champion's new company, or a heads-up that an account
just lost its champion.

```mermaid
flowchart TD
    T["Daily schedule"] --> B["check_champions<br/>what changed, new company's fit,<br/>allowed actions"]
    B --> C["Model picks an action,<br/>writes the alert<br/>and any email"]
    C --> D["record_assessment"]
    D -- "someone is online" --> G{{"Person<br/>approves?"}}
    G -- "yes" --> H["post_alert<br/>send_outreach_email"]
    D -- "scheduled run,<br/>no one to approve" --> Q["queue_for_review"]

    classDef code fill:#dbeafe,stroke:#2563eb,color:#1e3a8a
    classDef model fill:#ede9fe,stroke:#7c3aed,color:#4c1d95
    classDef human fill:#fef3c7,stroke:#d97706,color:#78350f
    classDef act fill:#dcfce7,stroke:#16a34a,color:#14532d
    classDef stop fill:#f3f4f6,stroke:#6b7280,color:#111827
    class B,D code
    class C model
    class G human
    class H act
    class T,Q stop
```

**Good to know:** outreach being allowed doesn't make it right. If the relationship ended badly,
the agent alerts the owner instead of emailing.

## 6. pipeline-analyst

**In one line:** answers pipeline and forecast questions with numbers whose definitions live in
code.

**Use it when** you ask "what's our coverage this quarter?", "what's our win rate?" or "which
deals have stalled?".

```mermaid
flowchart TD
    A["Question"] --> B["Model works out<br/>which metric and scope"]
    B --> C["Metric tools<br/>pipeline, win rate,<br/>coverage, stalled deals"]
    B --> D["query_opportunities<br/>filters and group-by,<br/>no SQL"]
    C --> E["Answer: the number,<br/>its definition,<br/>the as-of date"]
    D --> E

    classDef code fill:#dbeafe,stroke:#2563eb,color:#1e3a8a
    classDef model fill:#ede9fe,stroke:#7c3aed,color:#4c1d95
    classDef stop fill:#f3f4f6,stroke:#6b7280,color:#111827
    class C,D code
    class B model
    class A,E stop
```

**Good to know:** it is read-only. It never changes a deal or predicts what will close.

## 7. deal-postmortem

**In one line:** finds the real reason a deal was lost, backed by quotes from the record.

**Use it when** a deal closed-lost and the reason in the CRM ("price") might not be the real one.

```mermaid
flowchart TD
    A["Opportunity id"] --> B["get_deal<br/>can it have<br/>a postmortem?"]
    B -- "no" --> S["Say why, stop"]
    B -- "yes" --> C["Model picks the reason,<br/>with quotes"]
    C --> D["record_finding<br/>checks every quote<br/>word for word"]
    D -- "quote doesn't match" --> C
    D -- "CRM agrees" --> N["Nothing to change"]
    D -- "CRM disagrees" --> G{{"Person<br/>approves?"}}
    G -- "yes" --> H["update_crm_loss_reason"]

    classDef code fill:#dbeafe,stroke:#2563eb,color:#1e3a8a
    classDef model fill:#ede9fe,stroke:#7c3aed,color:#4c1d95
    classDef human fill:#fef3c7,stroke:#d97706,color:#78350f
    classDef act fill:#dcfce7,stroke:#16a34a,color:#14532d
    classDef stop fill:#f3f4f6,stroke:#6b7280,color:#111827
    class B,D code
    class C model
    class G human
    class H act
    class A,S,N stop
```

**Good to know:** the buyer's own words outweigh a rep's guess, and the cause wins over the last
event (a rival that won only on price is a *price* loss).

## 8. call-grader

**In one line:** scores a sales call transcript against a talk track and gives two coaching
points.

**Use it when** a manager wants a fair, specific scorecard the rep can learn from.

```mermaid
flowchart TD
    A["Call id"] --> B["get_call<br/>talk share, questions,<br/>longest monologue"]
    B -- "can't be graded" --> S["Say why, stop"]
    B -- "ready" --> C["Model scores each part<br/>quote, reasoning, score"]
    C --> D["grade_call<br/>checks quotes,<br/>adds up the total"]
    D -- "problems" --> C
    D -- "accepted" --> G{{"Person<br/>approves?"}}
    G -- "yes" --> H["save_scorecard"]

    classDef code fill:#dbeafe,stroke:#2563eb,color:#1e3a8a
    classDef model fill:#ede9fe,stroke:#7c3aed,color:#4c1d95
    classDef human fill:#fef3c7,stroke:#d97706,color:#78350f
    classDef act fill:#dcfce7,stroke:#16a34a,color:#14532d
    classDef stop fill:#f3f4f6,stroke:#6b7280,color:#111827
    class B,D code
    class C model
    class G human
    class H act
    class A,S stop
```

**Good to know:** if the model can't quote it from the transcript, it didn't happen.

## 9. crm-hygiene

**In one line:** a weekly scan for duplicate records, empty fields and records owned by people
who have left.

**Use it when** you want a tidy CRM without anyone merging records by hand.

```mermaid
flowchart TD
    T["Weekly schedule"] --> B["scan_crm<br/>duplicates, empty fields,<br/>inactive owners"]
    B --> C["Model picks which<br/>duplicate to keep"]
    C --> D["record_merge_decision"]
    D --> E["file_weekly_summary"]
    P["A person asks<br/>to apply a fix"] --> G{{"Person<br/>approves?"}}
    G -- "yes" --> H["merge_records<br/>update_record_field"]

    classDef code fill:#dbeafe,stroke:#2563eb,color:#1e3a8a
    classDef model fill:#ede9fe,stroke:#7c3aed,color:#4c1d95
    classDef human fill:#fef3c7,stroke:#d97706,color:#78350f
    classDef act fill:#dcfce7,stroke:#16a34a,color:#14532d
    classDef stop fill:#f3f4f6,stroke:#6b7280,color:#111827
    class B,D,E code
    class C model
    class G human
    class H act
    class T,P stop
```

**Good to know:** the weekly run only recommends. Nothing in the CRM changes until a person asks
for a fix and approves it, and the agent never makes up a value to fill a field.

## 10. router

**In one line:** the front door. It sends each request to the right agent, asks one question
when it can't tell, or says when nothing fits.

```mermaid
flowchart TD
    A["Any request"] --> B["match_request<br/>keyword hint"]
    B --> C["Model decides"]
    C -- "clear" --> D["hand_off<br/>to one agent"]
    D --> E["That agent's reply,<br/>passed back"]
    C -- "unclear" --> Q["Ask one question"]
    C -- "nothing fits" --> N["Say so, and what<br/>the agents do cover"]

    classDef code fill:#dbeafe,stroke:#2563eb,color:#1e3a8a
    classDef model fill:#ede9fe,stroke:#7c3aed,color:#4c1d95
    classDef stop fill:#f3f4f6,stroke:#6b7280,color:#111827
    class B,D code
    class C model
    class A,E,Q,N stop
```

**Good to know:** it never does the specialists' work itself. Hand-offs use eve's workspace
agents, which eve marks experimental.

---

## Run it with your own Vercel account

You need Node.js 26 and your own Vercel account. The agents call models through
[Vercel AI Gateway](https://vercel.com/ai-gateway), so each person's usage is billed to their
own Vercel team. No credential is stored in the repo.

```sh
git clone https://github.com/RajaChaiban/eve-gtm-agents.git
cd eve-gtm-agents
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

```sh
npx eve dev --agent lead-qualifier     # talk to one agent
npx eve eval --agent lead-qualifier    # run its evals against the model
```

**Model.** Every agent uses `anthropic/claude-haiku-5.5` with low reasoning by default, which is
low-cost. To use another model, set `GTM_AGENT_MODEL` to any
[Gateway model id](https://vercel.com/ai-gateway/models). No code changes are needed.

**Checks that need no model at all:**

```sh
npx tsc                                          # typecheck the workspace
node --test agents/lead-qualifier/tests/*.test.ts
npx eve info --agent lead-qualifier
npx eve build
```

**Connect a real CRM.** [`packages/crm`](packages/crm) holds one connector interface with
HubSpot and Salesforce implementations, chosen by `CRM_PROVIDER` in `.env.local`.
lead-qualifier, account-research, reply-triage and follow-up-drafter use it; the other six still
read fixtures and write to the local outbox. With no `CRM_PROVIDER` set, every agent uses the
fixtures. See [packages/crm/README.md](packages/crm/README.md).

**Evals.** Every agent has evals for its decisions, its refusals, approval denials, prompt
injection planted in the data it reads, and pressure from the user to break a rule. Evals that
grade writing with an LLM judge carry the tag `judge`:

```sh
npx eve eval --agent router --exclude-tag judge   # only the evals with no LLM judge
npx eve eval --agent lead-qualifier --repeat 5    # pass rate over repeated runs
```

Each eval run writes to a fresh temporary outbox, so results don't depend on earlier runs.

How the agents are built, and the rules every new agent must follow, are in
[CONTRIBUTING.md](CONTRIBUTING.md).

## What has and has not been verified

As of 14 December 2026, with eve 1.10.0 and Node 26.

**Verified:**

- `npx tsc` reports no errors across the workspace, evals included.
- 1,211 unit tests pass across the ten agents (95 to 166 per agent), plus 55 for the CRM
  connector.
- `npx eve info` reports 0 errors and 0 warnings for every agent, and `npx eve build` completes.
- 179 evals load with `eve eval --list`; 92 of them use no LLM judge.
- Every agent was reviewed twice by separate reviewers, and each finding was fixed and
  confirmed. The evals were then reviewed agent by agent, and the rules they showed were
  prompt-only were moved into code.

**Not yet verified:**

- **No agent has run against a real model.** The evals are written and load, but none has been
  run, so how well the agents judge and write is untested, and the judge thresholds are first
  guesses.
- **No router hand-off has reached another agent.**
- **Nothing has been deployed.**
- **Known limits** are listed in each agent's README.

## License

Not yet chosen.
