# How agents in this repo are built

Every agent follows the same rules. `agents/lead-qualifier/` is the reference: read it before
writing or changing another agent. eve's own docs are in `node_modules/eve/docs` (start with
`README.md` and `API-INDEX.md`). Do not guess an eve API; take it from those docs.

## The setting

The seller is the fictional company **Harbor**, a deployment platform for web apps. Its ideal
customer is a B2B software company with 50 to 2,000 employees and a web product. Buyers are the
CTO, VP Engineering, Head of Platform and Engineering Manager. All people and companies are
invented and use `.example` domains. No agent contacts a real system: data comes from fixture
files, and "outward" actions write to a local outbox under `.eve/outbox/`.

## Design rules

1. **Rules live in code, not in the prompt.** Anything a spreadsheet formula could check is a pure
   function in `agent/lib/` with unit tests. The model does only the judgment: reading free text,
   weighing evidence, writing. Tools re-check the model's answer against the rules and reject it
   (`accepted: false` plus the allowed values) when it breaks one.
2. **Reasons before decision.** A tool that records a decision takes the reasons first and the
   decision last in its input schema. Zod key order is kept in the schema the model sees.
3. **Small surface.** At most 5 tools. `instructions.md` under about 60 lines, in plain language.
   Set `defaultTools: false` in `agent/agent.ts`; without it eve adds bash, file and web tools.
4. **Every outward action needs approval.** Sending, writing to the CRM, merging records: all use
   `approval: always()` from `eve/tools/approval`. An omitted `approval` means no gate.
5. **Data sources sit behind an interface** in `agent/lib/providers.ts`, with the fixture version
   beside it, so a real provider can replace the fixture.
6. **Tests that need no model key.** Unit tests for `agent/lib/` in `agents/<name>/tests/`, run
   with `node --test agents/<name>/tests/*.test.ts`. Relative imports carry the `.ts` extension
   and type-only imports use `import type`, or Node cannot run the files.
7. **eve evals** in `agents/<name>/evals/`: one `evals.config.ts` and 3 to 6 `.eval.ts` files that
   cover each main outcome and the approval step, with tool stubs where that makes them
   deterministic. They need a model key to run, so never report them as passing unless they ran.
8. **A README per agent**: what it does, a file map, how to run it, what is mocked, and what has
   and has not been verified. No performance or return-on-investment claims.

## eve patterns used here

Tool (the file name is the tool name):

```ts
// agent/tools/research_company.ts
import { defineTool } from "eve/tools";
import { z } from "zod";
export default defineTool({
  description: "Written for the model.",
  inputSchema: z.object({ domain: z.string().min(1) }),
  async execute({ domain }, ctx) { return { found: false, domain }; },
});
```

Approval:

```ts
import { always } from "eve/tools/approval";
approval: { request: always(), prompt: ({ input }) => `Save this note to ${input.accountId}?` },
```

The prompt should show the person everything they are approving, such as the whole email body.
To refuse a call that breaks a rule before a person is asked, use a function policy that
re-checks the input and returns `{ type: "denied", reason }`; see
`agents/lead-qualifier/agent/tools/send_email.ts`. Keep the same check in `execute` as well.

Skill: `agent/skills/<name>/SKILL.md` with a `description` in the frontmatter.

Eval (the file path is the eval id; a run that should stop at an approval asserts
`t.awaitingInput()`, not `t.succeeded()`):

```ts
import { defineEval } from "eve/evals";
export default defineEval({
  description: "A qualified lead is recorded and the email waits for approval.",
  async test(t) {
    const turn = await t.send("form text");
    turn.calledTool("record_qualification", { input: { category: "QUALIFIED" } });
    turn.calledTool("send_email", { status: "pending", count: 1 });
    t.awaitingInput();
  },
});
```

Tool stubs in evals need `allowToolStubs: true` for local callers; see
`agents/lead-qualifier/agent/channels/eve.ts`. A stub replaces `execute` only: approval and input
validation still run.

## Checks

Run from the repo root, one at a time:

```sh
npx tsc
node --test agents/<name>/tests/*.test.ts
node --test packages/crm/tests/*.test.ts
npx eve info --agent <name>
npx eve eval --agent <name> --list
```

`eve dev` and `eve eval` (without `--list`) install a sandbox package on first run and change
`package.json`.
