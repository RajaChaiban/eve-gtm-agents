import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CrmError, createFixtureConnector, getCrmConnector, selectedProvider, type CrmContact } from "../src/index.ts";
import { acmeDefinition } from "../src/connectors/TEMPLATE.ts";
import { CONNECTORS } from "../src/registry.ts";
import { mockFetch } from "./mock-fetch.ts";

const notConfigured = (pattern: RegExp, mustNotContain: string[] = []) => (e: unknown) => {
  assert.ok(e instanceof CrmError);
  assert.equal(e.code, "not_configured");
  assert.match(e.message, pattern);
  for (const s of mustNotContain) assert.ok(!e.message.includes(s), `message leaks ${s}`);
  return true;
};

describe("getCrmConnector", () => {
  it("returns the fixture when CRM_PROVIDER is unset, blank or fixture", () => {
    for (const env of [{}, { CRM_PROVIDER: "" }, { CRM_PROVIDER: " Fixture " }]) {
      assert.equal(selectedProvider(env), "fixture");
      assert.equal(getCrmConnector(env).provider, "fixture");
    }
  });

  it("lists the missing variable names, never values", () => {
    assert.throws(() => getCrmConnector({ CRM_PROVIDER: "hubspot" }), notConfigured(/HUBSPOT_ACCESS_TOKEN/));
    assert.throws(
      () => getCrmConnector({ CRM_PROVIDER: "salesforce", SALESFORCE_CLIENT_ID: "only-the-id" }),
      notConfigured(/SALESFORCE_INSTANCE_URL, SALESFORCE_ACCESS_TOKEN or SALESFORCE_CLIENT_ID\+SALESFORCE_CLIENT_SECRET/, [
        "only-the-id",
      ]),
    );
  });

  it("names the known CRMs for an unknown provider", () => {
    assert.throws(() => getCrmConnector({ CRM_PROVIDER: "zoho" }), notConfigured(/fixture, hubspot, salesforce/));
  });

  it("builds HubSpot and Salesforce from the environment, with injected fetch", async () => {
    const mock = mockFetch([{ status: 200, json: { results: [] } }]);
    const hs = getCrmConnector({ CRM_PROVIDER: "HubSpot", HUBSPOT_ACCESS_TOKEN: "pat-xyz" }, { fetch: mock.fetch });
    assert.equal(hs.provider, "hubspot");
    await hs.listContacts();
    assert.equal(mock.requests[0]!.headers.Authorization, "Bearer pat-xyz");
    const sf = getCrmConnector({
      CRM_PROVIDER: "salesforce",
      SALESFORCE_INSTANCE_URL: "https://harbor-test.my.salesforce.com",
      SALESFORCE_ACCESS_TOKEN: "tok",
    });
    assert.equal(sf.provider, "salesforce");
    assert.deepEqual(sf.capabilities.merge, []);
  });

  it("accepts a new CRM from one definition (the template)", async () => {
    assert.throws(() => getCrmConnector({ CRM_PROVIDER: "acme" }, {}, [...CONNECTORS, acmeDefinition]), notConfigured(/ACME_API_KEY/));
    const mock = mockFetch([{ status: 200, json: { data: [{ id: "p1", first_name: "Ana", email: "ana@quillon.example" }] } }]);
    const acme = getCrmConnector({ CRM_PROVIDER: "acme", ACME_API_KEY: "k" }, { fetch: mock.fetch }, [...CONNECTORS, acmeDefinition]);
    const page = await acme.listContacts();
    assert.equal(page.items[0]!.email, "ana@quillon.example");
  });
});

const contact = (id: string, email: string, accountId: string | null = null): CrmContact => ({
  id,
  firstName: "A",
  lastName: id,
  email,
  title: "",
  phone: "",
  accountId,
  ownerId: "u1",
  leadStatus: null,
  doNotContact: false,
  createdAt: null,
  lastActivityAt: null,
});

describe("fixture connector", () => {
  const seed = () =>
    createFixtureConnector({
      users: [{ id: "u1", name: "Dana Lee", email: "dana@harbor.example", active: true }],
      contacts: [contact("c1", "a@tallgrass.example", "a1"), contact("c2", "A@Tallgrass.example", "a2"), contact("c3", "b@x.example")],
      accounts: [
        { id: "a1", name: "Tallgrass", domain: "tallgrass.example", industry: "", employees: 420, ownerId: "u1", createdAt: null, lastActivityAt: null },
        { id: "a2", name: "Tallgrass Inc", domain: "www.tallgrass.example", industry: "", employees: null, ownerId: "u1", createdAt: null, lastActivityAt: null },
      ],
      deals: [
        {
          id: "d1",
          name: "Tallgrass",
          accountId: "a2",
          ownerId: "u1",
          stage: "proposal",
          status: "open",
          amount: 1000,
          closeDate: "2026-12-31",
          createdAt: null,
          lastActivityAt: null,
          lossReason: null,
        },
      ],
    });

  it("pages, finds by email and domain, and returns copies", async () => {
    const crm = seed();
    const first = await crm.listContacts({ limit: 2 });
    assert.deepEqual(first.items.map((c) => c.id), ["c1", "c2"]);
    assert.equal(first.nextCursor, "2");
    assert.deepEqual((await crm.listContacts({ cursor: "2" })).items.map((c) => c.id), ["c3"]);
    assert.equal((await crm.findContactByEmail(" B@X.example "))?.id, "c3");
    assert.deepEqual((await crm.findAccountsByDomain("TALLGRASS.example")).map((a) => a.id), ["a1", "a2"]);
    first.items[0]!.email = "changed";
    assert.equal((await crm.getContact("c1"))!.email, "a@tallgrass.example");
    assert.equal(await crm.getDeal("nope"), null);
  });

  it("records every write and applies it in memory", async () => {
    const crm = seed();
    await crm.updateRecordFields({ kind: "deal", id: "d1", fields: { stage: "closed_lost", lossReason: "price" } });
    await crm.createNote({ target: { kind: "account", id: "a1" }, body: "Brief" });
    await crm.mergeRecords({ kind: "account", keepId: "a1", mergeId: "a2" });
    await crm.setDoNotContact("c3");
    assert.deepEqual(
      crm.writes.map((w) => w.type),
      ["field_update", "note", "merge", "do_not_contact"],
    );
    assert.equal((await crm.getDeal("d1"))!.lossReason, "price");
    assert.equal((await crm.getDeal("d1"))!.accountId, "a1", "deals move to the survivor");
    assert.equal(await crm.getAccount("a2"), null);
    assert.equal((await crm.getContact("c2"))!.accountId, "a1");
    assert.equal((await crm.getContact("c3"))!.doNotContact, true);
    assert.equal((await crm.listActivities({ kind: "account", id: "a1" }))[0]!.body, "Brief");
  });

  it("enforces the same allowlist and not_found rules as the real connectors", async () => {
    const crm = seed();
    await assert.rejects(
      crm.updateRecordFields({ kind: "contact", id: "c1", fields: { doNotContact: "false" } as never }),
      (e: unknown) => e instanceof CrmError && e.code === "invalid",
    );
    await assert.rejects(
      crm.updateRecordFields({ kind: "contact", id: "zz", fields: { title: "CTO" } }),
      (e: unknown) => e instanceof CrmError && e.code === "not_found",
    );
    await assert.rejects(
      crm.mergeRecords({ kind: "contact", keepId: "c1", mergeId: "c1" }),
      (e: unknown) => e instanceof CrmError && e.code === "invalid",
    );
    assert.equal(crm.writes.length, 0);
  });
});
