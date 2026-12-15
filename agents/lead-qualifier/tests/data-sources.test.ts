// The parts of the CRM wiring that need no network: limits, the fail-closed
// lead check, error conversion, provider selection, the CRM-backed provider on
// @gtm/crm's in-memory connector, and Apollo with a mocked fetch.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createFixtureConnector, CrmError } from "@gtm/crm";
import { createApolloEnrichment, mapApolloOrganization, type FetchLike } from "../agent/lib/apollo.ts";
import { createCrmLeadProvider } from "../agent/lib/crm-provider.ts";
import { LeadDataError, toToolError } from "../agent/lib/data-errors.ts";
import { checkLead } from "../agent/lib/lead-check.ts";
import { cleanList, cleanText, createCallBudget, createTtlCache, hasHiddenChars } from "../agent/lib/limits.ts";
import { createLeadDataProvider, type LeadDataProvider } from "../agent/lib/providers.ts";
import type { LeadForm } from "../agent/lib/types.ts";

const form: LeadForm = {
  name: "Priya Raman",
  email: "priya.raman@tallgrass.example",
  company: "Tallgrass Software",
  jobTitle: "VP Engineering",
  message: "Our deploys take 40 minutes.",
};

describe("createCallBudget", () => {
  it("allows max distinct calls per session and does not count a replay twice", () => {
    const budget = createCallBudget(2);
    assert.equal(budget.take("s1", "c1"), true);
    assert.equal(budget.take("s1", "c1"), true);
    assert.equal(budget.take("s1", "c2"), true);
    assert.equal(budget.take("s1", "c3"), false);
    assert.equal(budget.take("s1", "c2"), true, "a replay of an allowed call still runs");
    assert.equal(budget.take("s2", "c1"), true, "another session has its own budget");
  });

  it("forgets the oldest session past maxSessions", () => {
    const budget = createCallBudget(1, 2);
    budget.take("s1", "c1");
    budget.take("s2", "c1");
    budget.take("s3", "c1");
    assert.equal(budget.take("s1", "c2"), true, "s1 was dropped, so it starts again");
  });
});

describe("createTtlCache", () => {
  it("reuses a value inside the ttl and reloads after it", async () => {
    let clock = 0;
    let loads = 0;
    const cache = createTtlCache<number>(100, 10, () => clock);
    const load = async () => ++loads;
    assert.equal(await cache.get("k", load), 1);
    assert.equal(await cache.get("k", load), 1);
    clock = 150;
    assert.equal(await cache.get("k", load), 2);
  });

  it("does not keep a failed load", async () => {
    const cache = createTtlCache<number>(1000);
    await assert.rejects(cache.get("k", async () => Promise.reject(new Error("down"))));
    assert.equal(await cache.get("k", async () => 7), 7);
  });
});

describe("cleanText and hasHiddenChars", () => {
  it("removes hidden and direction characters, flattens white space and cuts long text", () => {
    assert.equal(cleanText("a​b‮ c\n\n d"), "ab c d");
    assert.equal(cleanText("x".repeat(20), 10), `${"x".repeat(9)}…`);
    assert.equal(cleanText(42), "");
  });

  it("detects hidden characters, and is stable across repeated calls", () => {
    assert.equal(hasHiddenChars("plain text"), false);
    assert.equal(hasHiddenChars("evil‮txt"), true);
    assert.equal(hasHiddenChars("evil‮txt"), true);
    assert.equal(hasHiddenChars("zero​width"), true);
  });

  it("cleans a list and drops empty items", () => {
    assert.deepEqual(cleanList(["a", "", 3, " b "], 5), ["a", "b"]);
    assert.deepEqual(cleanList("not a list"), []);
  });
});

describe("toToolError", () => {
  it("never passes on the message of an unknown error", () => {
    const error = toToolError(new Error("GET https://crm.example?token=abc123 failed"), "crm");
    assert.equal(error.code, "internal");
    assert.doesNotMatch(error.message, /abc123|https/);
  });

  it("keeps a CrmError's code and hides anything that looks like a secret", () => {
    const error = toToolError(new CrmError("rate_limited", "Slow down, token: abc123", { provider: "hubspot" }));
    assert.equal(error.code, "rate_limited");
    assert.equal(error.retryable, true);
    assert.doesNotMatch(error.message, /abc123/);
  });
});

describe("checkLead", () => {
  it("fails closed: a data error allows only FOLLOW_UP", async () => {
    const down: LeadDataProvider = {
      mode: "crm",
      crm: null,
      enrichLead: async () => {
        throw new LeadDataError("unavailable", "crm", "The CRM did not answer.");
      },
      researchCompany: async () => null,
    };
    const result = await checkLead(down, form);
    assert.equal(result.ok, false);
    assert.deepEqual(result.rules.allowedCategories, ["FOLLOW_UP"]);
    if (!result.ok) {
      assert.equal(result.error.code, "unavailable");
      assert.match(result.rules.qualifiedBlockers.join(" "), /could not be loaded/);
    }
  });
});

describe("createLeadDataProvider", () => {
  it("uses the fixture provider by default", () => {
    const provider = createLeadDataProvider({});
    assert.equal(provider.mode, "fixture");
    assert.equal(provider.crm, null);
  });

  it("refuses enrichment without a CRM instead of treating customers as new leads", async () => {
    const provider = createLeadDataProvider({ LEAD_ENRICHMENT_PROVIDER: "apollo", APOLLO_API_KEY: "k" });
    assert.equal(provider.mode, "unconfigured");
    await assert.rejects(provider.enrichLead(form.email), (error: unknown) => {
      return error instanceof LeadDataError && error.code === "not_configured";
    });
  });

  it("does not throw for a CRM with missing variables; every call fails as not_configured", async () => {
    const provider = createLeadDataProvider({ CRM_PROVIDER: "hubspot" });
    assert.equal(provider.mode, "unconfigured");
    const result = await checkLead(provider, form);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.error.code, "not_configured");
  });
});

describe("createCrmLeadProvider", () => {
  const connector = () =>
    createFixtureConnector({
      users: [{ id: "u_1", name: "Sam Owner", email: null, active: true }],
      contacts: [
        {
          id: "c_1",
          firstName: "Priya",
          lastName: "Raman",
          email: "priya.raman@tallgrass.example",
          title: "VP Engineering",
          phone: "",
          accountId: "a_1",
          ownerId: "u_1",
          leadStatus: null,
          doNotContact: true,
          createdAt: null,
          lastActivityAt: null,
        },
      ],
      accounts: [
        {
          id: "a_1",
          name: "Tallgrass Software",
          domain: "tallgrass.example",
          industry: "Software",
          employees: 420,
          ownerId: "u_1",
          createdAt: null,
          lastActivityAt: null,
        },
      ],
      deals: [],
    });

  it("reads the contact, account, owner and do-not-contact flag; unknown facts stay unknown", async () => {
    const provider = createCrmLeadProvider(connector());
    const result = await provider.enrichLead("Priya.Raman@tallgrass.example");
    assert.equal(provider.mode, "crm");
    assert.deepEqual(result.crm, {
      contactId: "c_1",
      accountId: "a_1",
      ownerId: "u_1",
      ownerName: "Sam Owner",
      doNotContact: true,
    });
    assert.equal(result.company?.employees, 420);
    assert.equal(result.company?.businessModel, "UNKNOWN");
    assert.equal(result.company?.hasWebProduct, null);
    assert.match((result.warnings ?? []).join(" "), /No company-enrichment source/);
  });

  it("finds nothing for an unknown address and has no research without enrichment", async () => {
    const provider = createCrmLeadProvider(connector());
    const result = await provider.enrichLead("someone@unknown.example");
    assert.equal(result.person, null);
    assert.equal(result.company, null);
    assert.equal(await provider.researchCompany("tallgrass.example"), null);
  });
});

describe("Apollo enrichment", () => {
  it("maps a clear SaaS signal to yes and leaves the rest unknown", () => {
    const facts = mapApolloOrganization(
      { name: "Tallgrass", estimated_num_employees: 420, industry: "Computer Software", keywords: ["B2B", "SaaS"] },
      "tallgrass.example",
    );
    assert.equal(facts.businessModel, "B2B");
    assert.equal(facts.sellsSoftware, true);
    assert.equal(facts.hasWebProduct, true);
    const vague = mapApolloOrganization({ name: "Mystery", industry: "Retail" }, "mystery.example");
    assert.equal(vague.businessModel, "UNKNOWN");
    assert.equal(vague.sellsSoftware, null);
    assert.equal(vague.employees, null);
  });

  it("needs a key, never sends a non-hostname, and maps HTTP errors to codes", async () => {
    assert.throws(() => createApolloEnrichment({ apiKey: " " }), /APOLLO_API_KEY/);
    const urls: string[] = [];
    const fetch429: FetchLike = async (url) => {
      urls.push(url);
      return new Response("{}", { status: 429 });
    };
    const apollo = createApolloEnrichment({ apiKey: "k", fetch: fetch429 });
    assert.equal(await apollo.lookup("https://evil.example/path"), null);
    assert.equal(urls.length, 0);
    await assert.rejects(apollo.lookup("tallgrass.example"), (error: unknown) => {
      return error instanceof LeadDataError && error.code === "rate_limited";
    });
  });

  it("reads an empty organization as not found", async () => {
    const fetchEmpty: FetchLike = async () => Response.json({ organization: {} });
    const apollo = createApolloEnrichment({ apiKey: "k", fetch: fetchEmpty });
    assert.equal(await apollo.lookup("tallgrass.example"), null);
  });
});
