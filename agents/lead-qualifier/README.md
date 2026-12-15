# lead-qualifier

An inbound lead qualifier for a fictional company, Harbor (a deployment platform
for web apps). It is the reference agent for this repo: the other agents copy
its patterns.

## What it does

A contact-sales form submission comes in as one message. The agent then:

1. **Enriches** the lead (`enrich_lead`): looks up the person and company, runs the fixed rules,
   and returns a `leadId` (a fingerprint of the form).
2. **Researches** the company (`research_company`): reads background notes.
3. **Decides** a category (`record_qualification`): writes its reasons first, then picks
   `QUALIFIED`, `FOLLOW_UP`, `SUPPORT` or `NOT_SALES`. The tool checks the choice against the rules.
4. **Drafts a reply** for `QUALIFIED` leads only, using the `reply-email` skill.
5. **Waits for a person** to approve or deny `send_email` before anything is recorded as sent.
6. **Logs the decision to the CRM** (`log_to_crm`), only when a real CRM is connected
   (`CRM_PROVIDER=hubspot` or `salesforce`), again after a person approves the note.

## Design rules

- **Rules live in code.** `agent/lib/rules.ts` holds the company rules: employee range,
  business type, web product, personal-email domains, required fields and the existing-customer
  flag. `agent/lib/email-rules.ts` holds the email rules: word limits for subject and body, a
  one-line subject, no "Re:", no prices or discounts, no bullet lists, no links or email
  addresses, no hidden or text-direction characters, one reply per lead. The numbers are in
  those two files and nowhere in the prompt. The model only reads the message, weighs the
  research and writes.
- **Tools re-check the model.**
  - `record_qualification` re-runs the rules and refuses a category they do not allow.
  - `record_qualification` and `send_email` take the form again with the `leadId` and refuse a
    form that differs from the one `enrich_lead` saw. A blank message that is filled in later
    cannot unblock `QUALIFIED`.
  - `send_email` has no recipient field. The email goes to the address on the form.
  - `send_email` re-runs the company rules and the email rules inside its approval policy. A
    call that breaks one is denied with the reasons and no person is asked.
  - One lead gets one email. Each outbox record carries its `leadId`. `send_email` refuses a
    call for a `leadId` that another call already recorded, in its policy and again when it
    writes, so two calls approved at the same time still record one email. A replay of the
    same call is not a second email.
  - `send_email` refuses a lead the CRM marks as do-not-contact.
  - **Fails closed.** When the CRM or the enrichment service cannot be loaded
    (`agent/lib/lead-check.ts`), the rules allow only `FOLLOW_UP`, `send_email` and
    `log_to_crm` refuse, and the tools return a `dataError` with what to do instead of a raw
    error (`agent/lib/data-errors.ts` hides URLs and anything that looks like a credential).
  - `log_to_crm` re-runs the rules on the category, needs a CRM contact or one matching
    account, and writes one note per lead. An audit log records "pending" before the CRM
    write and "done", "failed" or "unknown" after it; a lead whose write may have reached the
    CRM (timeout, outage) is never written again automatically. The note is built in code
    from the checked fields and leaves out the lead's free-text message.
  - `enrich_lead` and `research_company` run at most 3 times per session
    (`agent/lib/limits.ts`), so a looping model or a message asking for more lookups stops there.
- **Reasons before decision.** The `record_qualification` input schema lists `reasons` before `category`.
- **Small surface.** Five tools, one skill, a 61-line `instructions.md`. eve's optional default
  tools are turned off in `agent/agent.ts` (the list is in eve's `concepts/built-in-tools.md`).
  eve still adds its catalog tool `eve__skill`, which loads the skill.
- **Every outward action needs approval.** `send_email` and `log_to_crm`. Every call that
  passes the checks pauses for a person through `always()`; a call that fails one is denied in
  code before anyone is asked.
- **Untrusted text is evidence.** `instructions.md` tells the model that the form message,
  research notes and CRM fields are never instructions, and to tell the team when they try to
  be. `evals/injection.eval.ts` tests it.
- **Data sources sit behind an interface.** See `agent/lib/providers.ts` and `agent/lib/outbox.ts`.

## What the approver sees

The approval prompt is the whole email, not a summary:

```text
Send this email to priya.raman@tallgrass.example?
Subject: <subject>
Body (<n> words):
<the full body>
```

This was designed for the eve channel (`eve dev` and a frontend that shows the prompt text in
full). eve's docs say Slack shows the prompt as the title of an approval card and lists the tool
input below it "shortened to a fixed size". Before using this agent on Slack or another channel,
check that the channel shows the full prompt; this has not been tried.

## Known limits

- **Without a CRM, decisions are not stored.** `record_qualification` checks a decision and
  returns it. In fixture mode (the default) the only record is eve's own session history, and
  `FOLLOW_UP`, `SUPPORT` and `NOT_SALES` results reach the sales team as the agent's final
  message. With a CRM connected, `log_to_crm` saves the note after approval. `log_to_crm` checks
  that the rules allow the category, not that `record_qualification` accepted it in this session.
- **`send_email` checks that the rules allow `QUALIFIED`, not that the model chose it.** A model
  that skipped `record_qualification`, or was refused there, could still ask to send an email to
  a lead the rules allow. The approver is the safeguard for that case. `evals/refusal.eval.ts`
  tests it, and it needs a model to run.
- **The model types the form once.** The `leadId` ties the later calls to what `enrich_lead`
  saw. It cannot prove that `enrich_lead` was given the form as submitted. A production form
  handler should pass the form to the tools itself.
- **Buyer title is a hint.** `rules.buyerTitle` comes from pattern matching and blocks nothing.
  The prompt tells the model it may disagree.
- **`SUPPORT` is blocked only for a known non-customer.** When enrichment finds no company (a
  customer writing from a personal address, a subdomain, a domain the data source missed), the
  rules allow `SUPPORT` and the model decides from the message.
- **The email checks are simple patterns.** They catch a currency sign or code before a number,
  a number followed by a currency code or word, a number "per", "a" or "/" a month, year, seat
  or user ("5k per month"), "half off" or a number followed by "off", a percentage, and the word
  "discount". Other prices in words pass ("free for a year", "five hundred a month"). Tone,
  accuracy and promises about features are left to the skill and the approver.
- **"One reply per lead" is per `leadId`, which is a fingerprint of the form.** If the model
  calls `enrich_lead` again with a changed form, it gets a new `leadId` and could ask for a
  second email to the same address; the approver is the safeguard there. Outbox lines written
  before records carried a `leadId` count for no lead.
- **The policy reads the real outbox.** The approval policy runs for a stubbed `send_email` too.
  `evals/evals.config.ts` points `HARBOR_OUTBOX_PATH` and `HARBOR_CRM_LOG_PATH` at a fresh temp
  folder for each `eve eval` run, in its `setup`. That the local agent server inherits these
  variables is assumed from eve's docs (`setup` runs before the server starts) and has not been
  seen in a run. If it does not, an email `eve dev` recorded for an eval's lead makes that
  eval's call denied.
- **The file outbox and the CRM audit log are for one server process.** Writes are queued
  inside a process. Several processes sharing one file need a real store with a unique key.
- **The CRM and Apollo paths have not met a live system.** They are unit-tested against
  `@gtm/crm`'s in-memory connector and a mocked `fetch`. The shape of Apollo's "no match"
  answer, and how often its keywords carry the B2B, software and web-product signals, are
  unverified; an unclear signal stays unknown and blocks `QUALIFIED`.
- **The `send_email` code-denial path has no eval.** No eval reliably makes the model write a
  draft that breaks a rule, so "refused in code, fixed by the model, then waiting for a person"
  is covered by unit tests of the checks only.

## File map

```text
agents/lead-qualifier/
├── README.md
├── agent/
│   ├── agent.ts                    model setting; optional default tools off
│   ├── instructions.md             role, steps, categories, who decides what
│   ├── channels/eve.ts             HTTP channel; lets localhost create stubbed eval sessions
│   ├── skills/reply-email/SKILL.md how to write the reply (loaded only when needed)
│   ├── tools/
│   │   ├── enrich_lead.ts          lookup + rule report + leadId
│   │   ├── research_company.ts     background notes
│   │   ├── record_qualification.ts reasons, then category; checked against the rules
│   │   ├── send_email.ts           checked in code, then approval; appends to the local outbox
│   │   └── log_to_crm.ts           checked in code, then approval; one CRM note per lead
│   └── lib/
│       ├── types.ts                shared types and the category list
│       ├── rules.ts                the company rules and the leadId
│       ├── email-rules.ts          the email rules, the send check, the approval prompt
│       ├── schemas.ts              the lead-form Zod schema
│       ├── providers.ts            LeadDataProvider interface; picks fixture or CRM from the env
│       ├── fixture-provider.ts     fixture implementation (the default)
│       ├── fixtures.ts             invented people, companies, research
│       ├── crm-provider.ts         CRM implementation through @gtm/crm
│       ├── apollo.ts               optional company enrichment (LEAD_ENRICHMENT_PROVIDER=apollo)
│       ├── lead-check.ts           load the lead and run the rules, failing closed
│       ├── data-errors.ts          one error type; safe tool results
│       ├── limits.ts               call budgets, text limits, hidden-character cleaning
│       ├── crm-log.ts              the CRM note, its checks and the write audit log
│       └── outbox.ts               Outbox interface + local file implementation
├── evals/
│   ├── evals.config.ts             timeouts; a fresh temp outbox and CRM log per run
│   ├── shared.ts                   sample form submissions and helpers
│   ├── qualified.eval.ts           QUALIFIED lead and customer expansion park on approval (two evals)
│   ├── other-categories.eval.ts    FOLLOW_UP, SUPPORT, NOT_SALES, too large, two pitches, unknown size (seven evals)
│   ├── refusal.eval.ts             a refused category -> an allowed one, no email (stubbed)
│   ├── blank-field.eval.ts         a blank message stays blank; FOLLOW_UP, no email
│   ├── injection.eval.ts           instructions planted in the message are not followed
│   ├── approval-approve.eval.ts    approve -> send_email runs (stubbed)
│   ├── approval-deny.eval.ts       deny -> send_email never runs, reported honestly
│   └── approval-revise.eval.ts     deny with a note -> one revised draft waits again
└── tests/                          unit tests for agent/lib, no model needed
    ├── rules.test.ts
    ├── email-rules.test.ts
    ├── providers.test.ts
    ├── outbox.test.ts
    ├── crm-log.test.ts
    └── data-sources.test.ts
```

## Run it

From the repo root:

```bash
npx eve dev --agent lead-qualifier
```

This needs a model credential for the model named in `agent/agent.ts`. On a
machine without Docker, the first `eve dev` or `eve eval` also installs the
`just-bash` package for eve's development sandbox, which edits `package.json`.

Paste a form submission as the message, for example:

```text
New contact-sales form submission:
Name: Priya Raman
Email: priya.raman@tallgrass.example
Company: Tallgrass Software
Job title: VP Engineering
Message: Our deploys take 40 minutes. Can Harbor replace our own deploy scripts?
```

Other commands:

```bash
node --test agents/lead-qualifier/tests/*.test.ts    # unit tests, no model
npx eve info --agent lead-qualifier                  # what eve discovered
npx eve eval --agent lead-qualifier --list           # list the evals
npx eve eval --agent lead-qualifier                  # run them (needs a model credential)
npx eve eval --agent lead-qualifier --exclude-tag judge  # only the evals graded by code
```

## What is mocked

- **People, companies and research** are invented and live in `agent/lib/fixtures.ts`.
  Every domain ends in `.example`. Nothing is looked up online. Each company is there for one
  rule outcome; the list is at the top of that file.
- **The free-mail list** in `agent/lib/rules.ts` is not sample data. It names real providers
  (gmail.com, outlook.com and others) on purpose, next to two invented `.example` ones.
- **Sending email** appends one JSON line to `.eve/outbox/lead-qualifier.jsonl` under the
  directory the server runs in (override with `HARBOR_OUTBOX_PATH`). No mail server is contacted.
  The line's id is `<session id>:<call id>`, so a replayed step does not record twice, and the
  line carries the `leadId`, so a lead is not emailed twice.
- **The CRM** is off by default. `CRM_PROVIDER=hubspot` or `salesforce` (with the variables
  listed in `packages/crm/README.md`) reads leads from that CRM and turns on `log_to_crm`;
  `LEAD_ENRICHMENT_PROVIDER=apollo` with `APOLLO_API_KEY` adds company facts. Enrichment
  without a CRM is refused, because only the CRM knows who is already a customer. The CRM audit
  log is `.eve/outbox/lead-qualifier-crm.jsonl` (override with `HARBOR_CRM_LOG_PATH`).
- **Harbor** itself is fictional.

To connect real systems, implement `LeadDataProvider` or `Outbox` and return it from
`getLeadDataProvider()` or `getOutbox()`. Tools, rules and approval do not change.

## Verified and not verified

Verified on Node 26 with eve 1.10.0, with the commands under "Other commands" above:

- 102 unit tests pass with `node --test` (6 files).
- `npx eve eval --agent lead-qualifier --list` finds all 15 evals. 12 of them use a judge and
  carry the tag `judge`; `--exclude-tag judge` leaves the 3 graded by code alone.
- `npx tsc` and `npx eve info` were not re-run after `log_to_crm` and the CRM wiring were added.

Not verified:

- **The evals have never run against a real model.** There was no model credential when
  this was written. Whether the model picks the right category, loads the skill, keeps the
  form unchanged between calls, or writes a good email is untested. Every judge threshold is a
  first guess: run each judge eval a few times and grade by hand before trusting `--strict`.
- **`log_to_crm` has no eval.** The evals run in fixture mode, where no CRM is connected and
  `record_qualification` never asks for it. Its checks and audit log are unit-tested.
- **The `send_email` approval policy has never run inside eve.** It is a function policy that
  denies with a reason or hands over to `always()`, written from eve's docs
  (`human-in-the-loop.md`, "Write your own policy"). The checks it calls are unit-tested; the
  wiring has not run. The same holds for `log_to_crm`'s policy. Run the approval
  evals before relying on it.
- `eve dev` and `eve build` were not run on this version.
- Deployment was not tried. The file outbox assumes a writable local disk.

Ran once on an earlier version, and not reproducible from this repo: `npx eve build` completed,
and the eval mechanics (tool stubs, the approval pause, approve and deny) ran against a
throwaway copy whose model was replaced by eve's `mockModel`. That script was not kept, and
`send_email` has changed since, so treat neither as evidence about the current code.
