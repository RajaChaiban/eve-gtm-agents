import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createHubSpotConnector, type HubSpotConfig } from "../src/connectors/hubspot.ts";
import { CrmError } from "../src/errors.ts";
import { collectAll } from "../src/http.ts";
import { fakeSleep, mockFetch, type Scripted } from "./mock-fetch.ts";
import * as rec from "./recorded.ts";

const TOKEN = "test-token-not-a-real-hubspot-key";

function setup(script: Scripted[], extra: Partial<HubSpotConfig> = {}) {
  const mock = mockFetch(script);
  const clock = fakeSleep();
  const crm = createHubSpotConnector({
    accessToken: TOKEN,
    fetch: mock.fetch,
    sleep: clock.sleep,
    random: () => 0,
    ...extra,
  });
  return { crm, mock, clock };
}

async function rejectsWith(promise: Promise<unknown>, code: string): Promise<CrmError> {
  try {
    await promise;
  } catch (error) {
    assert.ok(error instanceof CrmError, `expected CrmError, got ${String(error)}`);
    assert.equal(error.code, code, error.message);
    return error;
  }
  assert.fail(`expected a CrmError with code ${code}`);
}

describe("hubspot reads", () => {
  it("lists contacts with the bearer token, requested properties and company association", async () => {
    const { crm, mock } = setup([{ status: 200, json: rec.hsContactsPage1 }]);
    const page = await crm.listContacts({ limit: 500 });
    const req = mock.requests[0]!;
    assert.equal(req.method, "GET");
    assert.equal(req.url.origin + req.url.pathname, "https://api.hubapi.com/crm/v3/objects/contacts");
    assert.equal(req.headers.Authorization, `Bearer ${TOKEN}`);
    assert.equal(req.url.searchParams.get("limit"), "100", "clamped to HubSpot's maximum");
    assert.equal(req.url.searchParams.get("associations"), "companies");
    assert.ok(req.url.searchParams.get("properties")!.split(",").includes("hs_email_optout"));
    assert.deepEqual(page.items[0], {
      id: "101",
      firstName: "Priya",
      lastName: "Raman",
      email: "priya.raman@tallgrass.example",
      title: "VP Engineering",
      phone: "+1 555 0100",
      accountId: "501",
      ownerId: "9001",
      leadStatus: "IN_PROGRESS",
      doNotContact: false,
      createdAt: "2026-02-03T10:15:00.000Z",
      lastActivityAt: "2026-11-20T08:00:00.000Z",
    });
    assert.equal(page.items[1]!.doNotContact, true);
    assert.equal(page.items[1]!.title, "");
    assert.equal(page.items[1]!.accountId, null);
    assert.equal(page.nextCursor, "NTI1Cg%3D%3D");
  });

  it("follows paging.next.after until the last page", async () => {
    const { crm, mock } = setup([
      { status: 200, json: rec.hsContactsPage1 },
      { status: 200, json: rec.hsContactsPage2 },
    ]);
    const all = await collectAll((cursor) => crm.listContacts({ cursor }));
    assert.deepEqual(
      all.map((c) => c.id),
      ["101", "102", "103"],
    );
    assert.equal(mock.requests[1]!.url.searchParams.get("after"), "NTI1Cg%3D%3D");
    assert.equal(mock.remaining(), 0);
  });

  it("maps a closed-lost deal, and reads the loss reason from a configured property", async () => {
    const custom = { ...rec.hsDeal, properties: { ...rec.hsDeal.properties, harbor_loss_reason: "price" } };
    const { crm, mock } = setup(
      [
        { status: 200, json: rec.hsDeal },
        { status: 200, json: custom },
      ],
      {},
    );
    const deal = await crm.getDeal("7001");
    assert.deepEqual(deal, {
      id: "7001",
      name: "Tallgrass - Platform",
      accountId: "501",
      ownerId: "9001",
      stage: "closedlost",
      status: "lost",
      amount: 48000,
      closeDate: "2026-10-15",
      createdAt: "2026-05-01T12:00:00.000Z",
      lastActivityAt: "2026-10-14T09:30:00.000Z",
      lossReason: "Went with a competitor on price",
    });
    assert.ok(mock.requests[0]!.url.searchParams.get("properties")!.split(",").includes("closed_lost_reason"));

    const custom2 = setup([{ status: 200, json: custom }], { lossReasonProperty: "harbor_loss_reason" });
    assert.equal((await custom2.crm.getDeal("7001"))!.lossReason, "price");
  });

  it("returns null for a missing record (404) and for an id HubSpot could never have, without a request", async () => {
    const { crm, mock } = setup([{ status: 404, json: rec.hsNotFound }]);
    assert.equal(await crm.getContact("999"), null);
    assert.equal(await crm.getContact("c_201"), null);
    assert.equal(mock.requests.length, 1);
  });

  it("finds a contact by email with idProperty=email", async () => {
    const { crm, mock } = setup([{ status: 200, json: rec.hsContactsPage1.results[0] }]);
    const contact = await crm.findContactByEmail("priya.raman@tallgrass.example");
    assert.equal(contact?.id, "101");
    const req = mock.requests[0]!;
    assert.equal(req.url.pathname, "/crm/v3/objects/contacts/priya.raman%40tallgrass.example");
    assert.equal(req.url.searchParams.get("idProperty"), "email");
  });

  it("searches companies by exact domain", async () => {
    const company = {
      id: "501",
      properties: { name: "Tallgrass Software", domain: "tallgrass.example", numberofemployees: "420" },
      createdAt: "2025-06-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      archived: false,
    };
    const { crm, mock } = setup([{ status: 200, json: { total: 1, results: [company] } }]);
    const found = await crm.findAccountsByDomain("https://www.Tallgrass.example/about");
    assert.deepEqual(found.map((a) => [a.id, a.domain, a.employees]), [["501", "tallgrass.example", 420]]);
    const req = mock.requests[0]!;
    assert.equal(req.method, "POST");
    assert.equal(req.url.pathname, "/crm/v3/objects/companies/search");
    assert.deepEqual((req.body as { filterGroups: unknown }).filterGroups, [
      { filters: [{ propertyName: "domain", operator: "EQ", value: "tallgrass.example" }] },
    ]);
  });

  it("lists deals of one company through its associations and a batch read", async () => {
    const company = { id: "501", properties: {}, associations: { deals: { results: [{ id: "7001" }, { id: "7001" }] } } };
    const { crm, mock } = setup([
      { status: 200, json: company },
      { status: 200, json: { status: "COMPLETE", results: [rec.hsDeal] } },
    ]);
    const page = await crm.listDeals({ accountId: "501" });
    assert.deepEqual(page.items.map((d) => d.id), ["7001"]);
    assert.equal(mock.requests[0]!.url.searchParams.get("associations"), "deals");
    assert.equal(mock.requests[1]!.url.pathname, "/crm/v3/objects/deals/batch/read");
    assert.deepEqual((mock.requests[1]!.body as { inputs: unknown }).inputs, [{ id: "7001" }]);
  });

  it("lists owners, active and archived, across pages", async () => {
    const { crm, mock } = setup([
      { status: 200, json: rec.hsOwnersActive },
      { status: 200, json: rec.hsOwnersActive2 },
      { status: 200, json: rec.hsOwnersArchived },
    ]);
    const users = await crm.listUsers();
    assert.deepEqual(users, [
      { id: "9001", name: "Dana Lee", email: "dana.lee@harbor.example", active: true },
      { id: "9002", name: "Sam Ortiz", email: "sam.ortiz@harbor.example", active: true },
      { id: "9003", name: "Former Rep", email: "former.rep@harbor.example", active: false },
    ]);
    assert.deepEqual(
      mock.requests.map((r) => [r.url.pathname, r.url.searchParams.get("archived"), r.url.searchParams.get("after")]),
      [
        ["/crm/v3/owners", "false", null],
        ["/crm/v3/owners", "false", "1"],
        ["/crm/v3/owners", "true", null],
      ],
    );
  });

  it("reads a contact's emails, calls and notes, newest first, as plain text", async () => {
    const { crm, mock } = setup([
      { status: 200, json: rec.hsContactWithEngagements },
      { status: 200, json: rec.hsEmailsBatch },
      { status: 200, json: rec.hsCallsBatch },
      { status: 200, json: rec.hsNotesBatch },
    ]);
    const activities = await crm.listActivities({ kind: "contact", id: "101" }, { kinds: ["email", "call", "note"] });
    assert.deepEqual(
      activities.map((a) => [a.id, a.kind, a.direction, a.subject]),
      [
        ["4001", "call", "outbound", "Discovery call"],
        ["3002", "email", "inbound", "RE: Harbor intro"],
        ["3001", "email", "outbound", "Harbor intro"],
        ["5001", "note", null, null],
      ],
    );
    assert.equal(activities[0]!.body, "Talked about preview deploys.");
    assert.equal(activities[3]!.body, "Met at a meetup & swapped cards.");
    assert.equal(mock.requests[0]!.url.searchParams.get("associations"), "emails,calls,notes");
    assert.deepEqual(
      mock.requests.slice(1).map((r) => r.url.pathname),
      ["/crm/v3/objects/emails/batch/read", "/crm/v3/objects/calls/batch/read", "/crm/v3/objects/notes/batch/read"],
    );
  });
});

describe("hubspot errors and retries", () => {
  it("waits out a 429 using Retry-After, then succeeds", async () => {
    const { crm, mock, clock } = setup([
      { status: 429, json: rec.hsRateLimited, headers: { "Retry-After": "2" } },
      { status: 200, json: rec.hsContactsPage2 },
    ]);
    const page = await crm.listContacts();
    assert.equal(page.items.length, 1);
    assert.deepEqual(clock.waits, [2000]);
    assert.equal(mock.requests.length, 2);
  });

  it("backs off exponentially without Retry-After and gives up as rate_limited", async () => {
    const limited: Scripted = { status: 429, json: rec.hsRateLimited };
    const { crm, clock } = setup([limited, limited, limited, limited]);
    const error = await rejectsWith(crm.listContacts(), "rate_limited");
    assert.equal(error.status, 429);
    assert.match(error.message, /TEN_SECONDLY_ROLLING/);
    assert.deepEqual(clock.waits, [500, 1000, 2000]);
  });

  it("retries a 429 on a POST (not processed) but not a 503 (it may have been)", async () => {
    const ok = { status: 201, json: { id: "8001", properties: {}, createdAt: "", updatedAt: "", archived: false } };
    const a = setup([{ status: 429, json: rec.hsRateLimited }, ok]);
    assert.deepEqual(await a.crm.createNote({ target: { kind: "contact", id: "101" }, body: "x" }), { id: "8001" });
    const b = setup([{ status: 503, json: {} }]);
    await rejectsWith(b.crm.createNote({ target: { kind: "contact", id: "101" }, body: "x" }), "unavailable");
    assert.equal(b.mock.requests.length, 1);
  });

  it("retries a 502 on a GET", async () => {
    const { crm, mock } = setup([{ status: 502, json: {} }, { status: 200, json: rec.hsContactsPage2 }]);
    assert.equal((await crm.listContacts()).items.length, 1);
    assert.equal(mock.requests.length, 2);
  });

  it("maps 401 to unauthorized without echoing the token", async () => {
    const { crm, mock } = setup([{ status: 401, json: { ...rec.hsUnauthorized, message: `Bad token ${TOKEN}` } }]);
    const error = await rejectsWith(crm.listContacts(), "unauthorized");
    assert.equal(mock.requests.length, 1, "a 401 is not retried");
    assert.ok(!error.message.includes(TOKEN));
    assert.ok(!JSON.stringify(error.toJSON()).includes(TOKEN));
  });

  it("maps 403 (missing scope) to unauthorized and 400 to invalid", async () => {
    const a = setup([{ status: 403, json: { status: "error", message: "This app hasn't been granted all required scopes", category: "MISSING_SCOPES" } }]);
    const e = await rejectsWith(a.crm.listAccounts(), "unauthorized");
    assert.match(e.message, /scope/);
    const b = setup([{ status: 400, json: { status: "error", message: "Property values were not valid", category: "VALIDATION_ERROR" } }]);
    await rejectsWith(b.crm.updateRecordFields({ kind: "deal", id: "7001", fields: { stage: "nope" } }), "invalid");
  });

  it("maps a write on a missing record to not_found", async () => {
    const { crm } = setup([{ status: 404, json: rec.hsNotFound }]);
    await rejectsWith(crm.updateRecordFields({ kind: "contact", id: "999", fields: { title: "CTO" } }), "not_found");
  });

  it("times out a hung request, retries GETs, then reports unavailable", async () => {
    const { crm, mock } = setup([{ hang: true }, { hang: true }], { timeoutMs: 20, maxRetries: 1 });
    const error = await rejectsWith(crm.listContacts(), "unavailable");
    assert.match(error.message, /within 20 ms/);
    assert.equal(mock.requests.length, 2);
  });
});

describe("hubspot writes send exactly the expected request", () => {
  it("createNote posts the body with the HubSpot-defined note association", async () => {
    const created = { id: "8001", properties: {}, createdAt: "", updatedAt: "", archived: false };
    const { crm, mock } = setup([
      { status: 201, json: created },
      { status: 201, json: created },
      { status: 201, json: created },
    ]);
    await crm.createNote({ target: { kind: "contact", id: "101" }, body: "Brief: strong fit." });
    await crm.createNote({ target: { kind: "account", id: "501" }, body: "b" });
    await crm.createNote({ target: { kind: "deal", id: "7001" }, body: "c" });
    const req = mock.requests[0]!;
    assert.equal(req.method, "POST");
    assert.equal(req.url.pathname, "/crm/v3/objects/notes");
    const body = req.body as { properties: Record<string, string>; associations: unknown };
    assert.equal(body.properties.hs_note_body, "Brief: strong fit.");
    assert.match(body.properties.hs_timestamp!, /^\d{4}-\d{2}-\d{2}T/);
    assert.deepEqual(body.associations, [
      { to: { id: "101" }, types: [{ associationCategory: "HUBSPOT_DEFINED", associationTypeId: 202 }] },
    ]);
    const typeIds = mock.requests.map(
      (r) => (r.body as { associations: Array<{ types: Array<{ associationTypeId: number }> }> }).associations[0]!.types[0]!.associationTypeId,
    );
    assert.deepEqual(typeIds, [202, 190, 214]);
  });

  it("updateRecordFields PATCHes only the mapped properties", async () => {
    const { crm, mock } = setup([{ status: 200, json: rec.hsDeal }], { lossReasonProperty: "harbor_loss_reason" });
    await crm.updateRecordFields({ kind: "deal", id: "7001", fields: { lossReason: "competitor", amount: 52000, closeDate: "2026-12-31" } });
    const req = mock.requests[0]!;
    assert.equal(req.method, "PATCH");
    assert.equal(req.url.pathname, "/crm/v3/objects/deals/7001");
    assert.deepEqual(req.body, { properties: { harbor_loss_reason: "competitor", amount: "52000", closedate: "2026-12-31" } });
  });

  it("refuses a field outside the allowlist before any request", async () => {
    const { crm, mock } = setup([]);
    const sneaky = { kind: "contact", id: "101", fields: { hs_email_optout: "false" } } as never;
    await rejectsWith(crm.updateRecordFields(sneaky), "invalid");
    await rejectsWith(crm.updateRecordFields({ kind: "deal", id: "7001", fields: { closeDate: "15/10/2026" } }), "invalid");
    await rejectsWith(crm.updateRecordFields({ kind: "contact", id: "101", fields: {} }), "invalid");
    assert.equal(mock.requests.length, 0);
  });

  it("mergeRecords posts primaryObjectId and objectIdToMerge", async () => {
    const { crm, mock } = setup([{ status: 200, json: { id: "101", properties: {}, createdAt: "", updatedAt: "", archived: false } }]);
    assert.deepEqual(await crm.mergeRecords({ kind: "account", keepId: "501", mergeId: "502" }), { survivorId: "101" });
    const req = mock.requests[0]!;
    assert.equal(req.url.pathname, "/crm/v3/objects/companies/merge");
    assert.deepEqual(req.body, { primaryObjectId: "501", objectIdToMerge: "502" });
  });

  it("setDoNotContact looks up the email, then unsubscribes it from all email", async () => {
    const { crm, mock } = setup([{ status: 200, json: rec.hsContactsPage1.results[0] }, { status: 204 }]);
    await crm.setDoNotContact("101");
    const req = mock.requests[1]!;
    assert.equal(req.method, "POST");
    assert.equal(req.url.pathname, "/communication-preferences/v4/statuses/priya.raman%40tallgrass.example/unsubscribe-all");
    assert.equal(req.url.searchParams.get("channel"), "EMAIL");
    assert.equal(req.body, null);
  });

  it("refuses to build without a token", () => {
    assert.throws(() => createHubSpotConnector({ accessToken: "" }), (e: unknown) => e instanceof CrmError && e.code === "not_configured");
  });
});
