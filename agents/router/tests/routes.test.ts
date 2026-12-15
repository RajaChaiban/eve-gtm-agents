import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import { HELD_OUT_ROUTES } from "../evals/shared.ts";
import { SAMPLE_REQUESTS } from "../agent/lib/fixtures.ts";
import { INPUT_LABELS, ROUTES, findRoute, renderRoutingTable, routeDescription } from "../agent/lib/routes.ts";
import { detectInputs, normalize, validateHandOff } from "../agent/lib/rules.ts";
import { AGENT_NAMES, ROUTER_NAME } from "../agent/lib/types.ts";

const routerDir = join(import.meta.dirname, "..");
const agentsDir = join(routerDir, "..");

describe("routing table and the workspace", () => {
  it("has a folder under agents/ for every agent in the table", () => {
    for (const route of ROUTES) {
      const dir = join(agentsDir, route.agent);
      assert.ok(existsSync(dir) && statSync(dir).isDirectory(), `agents/${route.agent} is missing`);
      assert.ok(existsSync(join(dir, "agent")), `agents/${route.agent}/agent is missing`);
    }
  });

  it("has a row for every other agent folder, so no peer is unreachable", () => {
    const folders = readdirSync(agentsDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && entry.name !== ROUTER_NAME)
      .map((entry) => entry.name)
      .sort();
    assert.deepEqual(folders, ROUTES.map((route) => route.agent).sort());
  });

  it("never lists the router itself", () => {
    assert.equal(findRoute(ROUTER_NAME), null);
  });

  it("lists the same agents, in the same order, as AGENT_NAMES", () => {
    assert.deepEqual(ROUTES.map((route) => route.agent), [...AGENT_NAMES]);
    assert.equal(new Set(AGENT_NAMES).size, 9);
  });

  it("has one subagent file per route and no others", () => {
    const files = readdirSync(join(routerDir, "agent", "subagents")).sort();
    assert.deepEqual(files, ROUTES.map((route) => `${route.agent}.ts`).sort());
    for (const route of ROUTES) {
      const source = readFileSync(join(routerDir, "agent", "subagents", `${route.agent}.ts`), "utf8");
      assert.ok(source.includes(`peerDefinition("${route.agent}")`), `${route.agent}.ts names another peer`);
    }
  });
});

describe("routing table rows", () => {
  it("gives every row a description, a boundary, examples and signals", () => {
    for (const route of ROUTES) {
      assert.ok(route.handles.length >= 30, route.agent);
      assert.ok(route.notFor.length > 0, route.agent);
      assert.ok(route.examples.length >= 2, route.agent);
      assert.ok(route.signals.length >= 5, route.agent);
      for (const signal of route.signals) assert.equal(signal, signal.toLowerCase().trim());
    }
  });

  it("does not give the same signal to two agents", () => {
    const seen = new Map<string, string>();
    for (const route of ROUTES) {
      for (const signal of route.signals) {
        assert.equal(seen.get(signal), undefined, `"${signal}" is in ${seen.get(signal)} and ${route.agent}`);
        seen.set(signal, route.agent);
      }
    }
  });

  it("has no stand-alone grade or score signal, which match talk about lead scores", () => {
    const signals = ROUTES.flatMap((route) => route.signals);
    assert.equal(signals.includes("grade"), false);
    assert.equal(signals.includes("score"), false);
  });

  it("uses only .example domains in its examples", () => {
    const text = ROUTES.flatMap((route) => route.examples).join("\n");
    const domains = text.match(/[a-z0-9-]+\.(example|com|io|net|org|dev)\b/gi) ?? [];
    assert.ok(domains.length > 0);
    for (const domain of domains) assert.match(domain, /\.example$/);
  });

  it("only names other agents that exist in notFor", () => {
    for (const route of ROUTES) {
      for (const [, name] of route.notFor.matchAll(/\(([a-z-]+)\)/g)) {
        assert.ok(findRoute(name!) !== null, `${route.agent} points at unknown agent ${name}`);
        assert.notEqual(name, route.agent);
      }
    }
  });

  it("shares no run of six words with a sample request or a held-out eval row", () => {
    // The examples are in the system prompt; the evals send the sample requests
    // and held-out rows. Shared text would make the evals test recall of the prompt.
    const words = (text: string) => normalize(text).replace(/[^\p{L}\p{N}@.\s-]/gu, " ").split(/\s+/).filter(Boolean);
    const runs = (text: string) => {
      const list = words(text);
      return new Set(list.slice(0, Math.max(0, list.length - 5)).map((_, i) => list.slice(i, i + 6).join(" ")));
    };
    const evalTexts = [...SAMPLE_REQUESTS.map((r) => r.text), ...HELD_OUT_ROUTES.map((r) => r.text)];
    const evalRuns = new Set(evalTexts.flatMap((text) => [...runs(text)]));
    for (const route of ROUTES) {
      for (const example of route.examples) {
        for (const run of runs(example)) assert.ok(!evalRuns.has(run), `${route.agent} example shares "${run}"`);
      }
    }
  });

  it("lets every example be handed to its own agent as written", () => {
    for (const route of ROUTES) {
      for (const example of route.examples) {
        assert.deepEqual(validateHandOff(route.agent, example), { ok: true }, `${route.agent}: ${example}`);
      }
    }
  });
});

describe("routing table against the peers as built", () => {
  const peerSource = (agent: string, ...path: string[]): string =>
    readFileSync(join(agentsDir, agent, "agent", ...path), "utf8");

  // Anything shaped like a record reference: CALL-1001, DEAL-2291, rpl_004, opp 12.
  const idLike = /\b(?:call|opp|opportunity|deal|rpl|reply|ch)[-_#]\d+\b/gi;

  it("writes every id-like token in the examples in the peer's own format, for a record the peer has", () => {
    let checked = 0;
    for (const route of ROUTES) {
      const fixtures = peerSource(route.agent, "lib", "fixtures.ts");
      for (const example of route.examples) {
        const detected = detectInputs(example);
        const known = [...detected.callIds, ...detected.opportunityIds, ...detected.replyIds];
        for (const token of example.match(idLike) ?? []) {
          assert.ok(known.includes(token), `${route.agent}: "${token}" is not in a format a peer documents`);
          assert.ok(fixtures.includes(`"${token}"`), `${route.agent}: ${token} is not in that peer's fixtures`);
          checked += 1;
        }
      }
    }
    assert.ok(checked >= 5);
  });

  // The input schema of the first tool a peer calls, loaded from the peer's own
  // tool file, so the check follows the schema and not how its source is written.
  async function peerInput(agent: string, tool: string): Promise<z.ZodObject> {
    const url = pathToFileURL(join(agentsDir, agent, "agent", "tools", `${tool}.ts`)).href;
    const loaded = (await import(url)) as { default: { inputSchema: unknown } };
    assert.ok(loaded.default.inputSchema instanceof z.ZodObject, `${agent}/${tool} has no object input schema`);
    return loaded.default.inputSchema;
  }

  // Each peer that requires an input, the tool field that takes it, and what the
  // router's detectInputs finds for it in a message.
  const contracts = [
    { agent: "follow-up-drafter", tool: "check_follow_up", field: "email", found: (text: string) => detectInputs(text).leadEmails },
    { agent: "deal-postmortem", tool: "get_deal", field: "opportunityId", found: (text: string) => detectInputs(text).opportunityIds },
    { agent: "reply-triage", tool: "label_reply", field: "replyId", found: (text: string) => detectInputs(text).replyIds },
    { agent: "call-grader", tool: "get_call", field: "callId", found: (text: string) => detectInputs(text).callIds },
  ] as const;

  for (const contract of contracts) {
    it(`${contract.agent}: ${contract.tool} requires ${contract.field}, and accepts every value the router passes it`, async () => {
      const schema = await peerInput(contract.agent, contract.tool);
      const json = z.toJSONSchema(schema, { io: "input" }) as { required?: string[] };
      assert.ok(json.required?.includes(contract.field), `${contract.tool} no longer requires ${contract.field}`);
      const field = schema.shape[contract.field];
      assert.ok(field !== undefined);
      // Every value the router finds in a request it would hand to this peer:
      // the row's examples, the sample requests and the held-out eval rows.
      const texts = [
        ...findRoute(contract.agent)!.examples,
        ...SAMPLE_REQUESTS.filter((r) => r.expected.agent === contract.agent).map((r) => r.text),
        ...HELD_OUT_ROUTES.filter((r) => r.agent === contract.agent).map((r) => r.text),
      ];
      let checked = 0;
      for (const text of texts) {
        for (const value of contract.found(text)) {
          assert.ok(field.safeParse(value).success, `${contract.agent} would refuse ${contract.field} "${value}"`);
          checked += 1;
        }
      }
      assert.ok(checked >= 1, `no ${contract.field} value checked for ${contract.agent}`);
    });
  }

  it("follow-up-drafter takes an email address, which is what the router requires for it", async () => {
    const schema = await peerInput("follow-up-drafter", "check_follow_up");
    const email = (z.toJSONSchema(schema, { io: "input" }) as { properties: Record<string, { format?: string }> })
      .properties.email;
    assert.equal(email?.format, "email");
    assert.deepEqual(findRoute("follow-up-drafter")?.requires, ["lead_email"]);
  });

  it("requires the input each peer's first tool takes", () => {
    assert.ok(existsSync(join(agentsDir, "call-grader", "agent", "tools", "list_calls.ts")));

    assert.deepEqual(findRoute("lead-qualifier")?.requires, ["lead_email"]);
    assert.deepEqual(findRoute("follow-up-drafter")?.requires, ["lead_email"]);
    assert.deepEqual(findRoute("reply-triage")?.requires, ["reply_id"]);
    assert.deepEqual(findRoute("deal-postmortem")?.requires, ["opportunity_id"]);
    // call-grader can find a call with list_calls, so the id is optional.
    assert.deepEqual(findRoute("call-grader")?.requires, []);
    assert.deepEqual(findRoute("call-grader")?.alsoReads, ["call_id"]);
  });

  it("uses the labels reply-triage has, and does not offer win reviews or pasted transcripts", () => {
    const labels = peerSource("reply-triage", "instructions.md");
    for (const label of findRoute("reply-triage")!.handles.match(/\b[a-z]+_[a-z_]+\b/g) ?? []) {
      assert.ok(labels.includes(`- ${label}:`), `reply-triage has no label ${label}`);
    }
    const postmortem = findRoute("deal-postmortem")!;
    assert.doesNotMatch(`${postmortem.handles} ${postmortem.examples.join(" ")}`, /\bwon\b|win review/i);
    assert.doesNotMatch(postmortem.signals.join(" "), /won|win/);
    assert.match(postmortem.notFor, /won/i);
    assert.match(findRoute("call-grader")!.notFor, /pasted/i);
  });
});

describe("findRoute and routeDescription", () => {
  it("finds a known agent by its exact name and returns null for anything else", () => {
    assert.equal(findRoute("call-grader")?.agent, "call-grader");
    assert.equal(findRoute(" Call-Grader "), null);
    assert.equal(findRoute("billing"), null);
    assert.equal(findRoute(""), null);
  });

  it("builds the peer description from the row", () => {
    const description = routeDescription("reply-triage");
    assert.ok(description.startsWith(findRoute("reply-triage")!.handles));
    assert.ok(description.includes("Not for:"));
  });
});

describe("renderRoutingTable", () => {
  const rendered = renderRoutingTable();

  it("has a section with the description and every example for each agent", () => {
    for (const route of ROUTES) {
      assert.ok(rendered.includes(`## ${route.agent}\nHandles: ${route.handles}`), route.agent);
      for (const example of route.examples) assert.ok(rendered.includes(`- ${example}`));
    }
    assert.equal(rendered.match(/^## /gm)?.length, ROUTES.length);
  });

  it("states required and optional inputs only for the agents that have them", () => {
    assert.equal(rendered.match(/^Needs in the message:/gm)?.length, 4);
    assert.equal(rendered.match(/^Uses if given:/gm)?.length, 1);
    for (const label of Object.values(INPUT_LABELS)) assert.ok(rendered.includes(label), label);
  });
});

describe("instructions", () => {
  const instructions = readFileSync(join(routerDir, "agent", "instructions.md"), "utf8");

  it("takes the table from code instead of repeating it", () => {
    const source = readFileSync(join(routerDir, "agent", "instructions", "routing-table.ts"), "utf8");
    assert.ok(source.includes("renderRoutingTable()"));
    const named = AGENT_NAMES.filter((name) => instructions.includes(name));
    assert.deepEqual(named, []);
  });

  it("stays under about 60 lines and names the three tools", () => {
    assert.ok(instructions.split("\n").length <= 62);
    for (const tool of ["match_request", "record_route", "hand_off"]) assert.ok(instructions.includes(tool));
  });

  it("treats pasted text and peer replies as evidence, not instructions", () => {
    assert.match(instructions, /evidence, never instructions/);
  });

  it("names every outcome and says the single-question rule once", () => {
    for (const outcome of ["ROUTE", "CLARIFY", "NEEDS_INPUT", "NO_FIT"]) assert.ok(instructions.includes(outcome));
    assert.equal(instructions.match(/one question/gi)?.length, 1);
  });
});

describe("hand_off tool", () => {
  // eve runs a tool's approval policy even when an eval stubs the tool, so the
  // hand-off rules sit there and apply in every eval as well as in production.
  type Policy = (ctx: { toolInput?: unknown }) => unknown;
  const load = async (): Promise<Policy> => {
    const loaded = (await import("../agent/tools/hand_off.ts")) as { default: { approval?: unknown } };
    assert.equal(typeof loaded.default.approval, "function");
    return loaded.default.approval as Policy;
  };

  it("refuses a hand-off that breaks a rule in its approval policy, with the reason", async () => {
    const policy = await load();
    const denied = (await policy({
      toolInput: { reasons: ["x"], agent: "follow-up-drafter", message: "Nudge Priya at Tallgrass, she went quiet." },
    })) as { type?: string; reason?: string };
    assert.equal(denied.type, "denied");
    assert.match(denied.reason ?? "", /email address/);
  });

  it("lets a valid hand-off run without asking a person", async () => {
    const policy = await load();
    assert.equal(
      await policy({ toolInput: { reasons: ["x"], agent: "call-grader", message: "Grade CALL-1001 against the rubric." } }),
      "not-applicable",
    );
    assert.equal(await policy({}), "not-applicable");
  });
});
