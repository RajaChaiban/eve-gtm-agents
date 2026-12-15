import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createSalesforceConnector, soqlString, type SalesforceConfig } from "../src/connectors/salesforce.ts";
import { CrmError } from "../src/errors.ts";
import { collectAll } from "../src/http.ts";
import { fakeSleep, mockFetch, type Scripted } from "./mock-fetch.ts";
import * as rec from "./recorded.ts";

const INSTANCE = "https://harbor-test.my.salesforce.com";
const TOKEN = "00DD0000000FAKE!stale.token.value";
const SECRET = "client-secret-value-123";

function setup(script: Scripted[], extra: Partial<SalesforceConfig> = {}) {
  const mock = mockFetch(script);
  const clock = fakeSleep();
  const crm = createSalesforceConnector({
    instanceUrl: INSTANCE,
    accessToken: TOKEN,
    fetch: mock.fetch,
    sleep: clock.sleep,
    random: () => 0,
    ...extra,
  });
  return { crm, mock, clock };
}

const soql = (req: { url: URL }) => req.url.searchParams.get("q");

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

describe("salesforce reads", () => {
  it("queries contacts with SOQL and follows nextRecordsUrl", async () => {
    const { crm, mock } = setup([
      { status: 200, json: rec.sfContactsPage1 },
      { status: 200, json: rec.sfContactsPage2 },
    ]);
    const first = await crm.listContacts();
    assert.equal(first.nextCursor, "/services/data/v66.0/query/01gD0000002HU6KIAW-2000");
    assert.deepEqual(first.items[0], {
      id: "003D000000QV9n2IAD",
      firstName: "Priya",
      lastName: "Raman",
      email: "priya.raman@tallgrass.example",
      title: "VP Engineering",
      phone: "+1 555 0100",
      accountId: "001D000000IqhSLIAZ",
      ownerId: "005D0000001KyEIIA0",
      leadStatus: null,
      doNotContact: false,
      createdAt: "2026-02-03T10:15:00.000Z",
      lastActivityAt: "2026-11-20T00:00:00.000Z",
    });
    assert.equal(first.items[1]!.doNotContact, true);
    assert.equal(first.items[1]!.firstName, "");
    const second = await crm.listContacts({ cursor: first.nextCursor! });
    assert.equal(second.nextCursor, null);
    assert.equal(second.items[0]!.doNotContact, true, "DoNotCall counts as do-not-contact");

    const [q1, q2] = mock.requests;
    assert.equal(q1!.url.origin + q1!.url.pathname, `${INSTANCE}/services/data/v66.0/query`);
    assert.match(soql(q1!)!, /^SELECT Id, FirstName, .* FROM Contact ORDER BY Id$/);
    assert.equal(q1!.headers.Authorization, `Bearer ${TOKEN}`);
    assert.equal(q2!.url.pathname, "/services/data/v66.0/query/01gD0000002HU6KIAW-2000");
    assert.equal(q2!.url.search, "", "nextRecordsUrl is followed without parameters");
  });

  it("collects every page", async () => {
    const { crm } = setup([
      { status: 200, json: rec.sfContactsPage1 },
      { status: 200, json: rec.sfContactsPage2 },
    ]);
    assert.equal((await collectAll((cursor) => crm.listContacts({ cursor }))).length, 3);
  });

  it("refuses a cursor that is not a query locator on this instance", async () => {
    const { crm, mock } = setup([]);
    await rejectsWith(crm.listContacts({ cursor: "https://evil.example/steal" }), "invalid");
    assert.equal(mock.requests.length, 0);
  });

  it("maps an opportunity, with the loss reason from the configured field", async () => {
    const { crm, mock } = setup([{ status: 200, json: rec.sfOpportunity }], { lossReasonField: "Loss_Reason__c" });
    const deal = await crm.getDeal("006D000000CkLwGIAV");
    assert.deepEqual(deal, {
      id: "006D000000CkLwGIAV",
      name: "Tallgrass - Platform",
      accountId: "001D000000IqhSLIAZ",
      ownerId: "005D0000001KyEIIA0",
      stage: "Closed Lost",
      status: "lost",
      amount: 48000,
      closeDate: "2026-10-15",
      createdAt: "2026-05-01T12:00:00.000Z",
      lastActivityAt: "2026-10-14T00:00:00.000Z",
      lossReason: "Competitor",
    });
    assert.match(soql(mock.requests[0]!)!, /, Loss_Reason__c FROM Opportunity WHERE Id = '006D000000CkLwGIAV' LIMIT 1$/);
  });

  it("leaves lossReason null when no field is configured", async () => {
    const { crm, mock } = setup([{ status: 200, json: rec.sfOpportunity }]);
    assert.equal((await crm.getDeal("006D000000CkLwGIAV"))!.lossReason, null);
    assert.ok(!soql(mock.requests[0]!)!.includes("Loss_Reason__c"));
  });

  it("returns null for an unknown or malformed id", async () => {
    const { crm, mock } = setup([{ status: 200, json: rec.sfEmpty }]);
    assert.equal(await crm.getContact("003D000000QV9n9IAD"), null);
    assert.equal(await crm.getContact("x' OR Name != '"), null);
    assert.equal(mock.requests.length, 1);
  });

  it("escapes quotes in SOQL string literals", async () => {
    assert.equal(soqlString("o'brien@x.example"), "'o\\'brien@x.example'");
    assert.equal(soqlString("a\\b"), "'a\\\\b'");
    const { crm, mock } = setup([{ status: 200, json: rec.sfEmpty }]);
    assert.equal(await crm.findContactByEmail("o'brien@x.example"), null);
    assert.match(soql(mock.requests[0]!)!, /WHERE Email = 'o\\'brien@x\.example' LIMIT 1$/);
  });

  it("finds accounts by domain from Website, keeping exact host matches only", async () => {
    const { crm, mock } = setup([{ status: 200, json: rec.sfAccountsByWebsite }]);
    const found = await crm.findAccountsByDomain("Tallgrass.example");
    assert.deepEqual(found.map((a) => [a.id, a.domain, a.employees]), [["001D000000IqhSLIAZ", "tallgrass.example", 420]]);
    assert.match(soql(mock.requests[0]!)!, /WHERE Website LIKE '%tallgrass\.example%' LIMIT 200$/);
  });

  it("lists users with their active flag", async () => {
    const { crm } = setup([{ status: 200, json: rec.sfUsers }]);
    assert.deepEqual(await crm.listUsers(), [
      { id: "005D0000001KyEIIA0", name: "Dana Lee", email: "dana.lee@harbor.example", active: true },
      { id: "005D0000001KyEKIA0", name: "Former Rep", email: "former.rep@harbor.example", active: false },
    ]);
  });

  it("reads tasks (emails, calls) and notes on a contact, newest first", async () => {
    const { crm, mock } = setup([
      { status: 200, json: rec.sfTasks },
      { status: 200, json: rec.sfNotes },
    ]);
    const activities = await crm.listActivities({ kind: "contact", id: "003D000000QV9n2IAD" }, { kinds: ["email", "call", "note"] });
    assert.deepEqual(
      activities.map((a) => [a.kind, a.direction, a.subject]),
      [
        ["call", "outbound", "Call"],
        ["email", null, "Email: Harbor intro"],
        ["note", null, "Meetup"],
      ],
    );
    assert.match(soql(mock.requests[0]!)!, /FROM Task WHERE WhoId = '003D000000QV9n2IAD'/);
    assert.match(soql(mock.requests[1]!)!, /FROM Note WHERE ParentId = '003D000000QV9n2IAD'/);
  });
});

describe("salesforce errors, retries and tokens", () => {
  it("retries a 503 on a GET with backoff", async () => {
    const { crm, clock } = setup([{ status: 503, json: [] }, { status: 200, json: rec.sfUsers }]);
    assert.equal((await crm.listUsers()).length, 2);
    assert.deepEqual(clock.waits, [500]);
  });

  it("does not retry REQUEST_LIMIT_EXCEEDED (a 24-hour limit) and maps it to rate_limited", async () => {
    const { crm, mock } = setup([{ status: 403, json: rec.sfRequestLimit }]);
    const error = await rejectsWith(crm.listUsers(), "rate_limited");
    assert.equal(error.status, 403);
    assert.equal(mock.requests.length, 1);
  });

  it("maps 401 to unauthorized when it cannot refresh, without echoing the token", async () => {
    const { crm, mock } = setup([{ status: 401, json: rec.sfInvalidSession }]);
    const error = await rejectsWith(crm.listUsers(), "unauthorized");
    assert.equal(mock.requests.length, 1);
    assert.ok(!error.message.includes(TOKEN));
  });

  it("refreshes the token with the client-credentials flow after a 401, then retries", async () => {
    const { crm, mock } = setup(
      [
        { status: 401, json: rec.sfInvalidSession },
        { status: 200, json: rec.sfToken },
        { status: 200, json: rec.sfUsers },
      ],
      { clientId: "3MVG9-consumer-key", clientSecret: SECRET },
    );
    assert.equal((await crm.listUsers()).length, 2);
    const tokenReq = mock.requests[1]!;
    assert.equal(tokenReq.method, "POST");
    assert.equal(tokenReq.url.href, `${INSTANCE}/services/oauth2/token`);
    assert.equal(tokenReq.headers.Authorization, undefined);
    assert.deepEqual(tokenReq.body, { grant_type: "client_credentials", client_id: "3MVG9-consumer-key", client_secret: SECRET });
    assert.equal(mock.requests[2]!.headers.Authorization, `Bearer ${rec.sfToken.access_token}`);
  });

  it("gets a token first when only client credentials are set, and hides a failed secret", async () => {
    const ok = setup(
      [
        { status: 200, json: rec.sfToken },
        { status: 200, json: rec.sfUsers },
      ],
      { accessToken: undefined, clientId: "id", clientSecret: SECRET },
    );
    await ok.crm.listUsers();
    assert.equal(ok.mock.requests[0]!.url.pathname, "/services/oauth2/token");

    const bad = setup([{ status: 400, json: { error: "invalid_client", error_description: `bad ${SECRET}` } }], {
      accessToken: undefined,
      clientId: "id",
      clientSecret: SECRET,
    });
    const error = await rejectsWith(bad.crm.listUsers(), "unauthorized");
    assert.ok(!error.message.includes(SECRET));
  });

  it("maps a PATCH on a missing record to not_found and a malformed id from the API to invalid", async () => {
    const a = setup([{ status: 404, json: rec.sfNotFound }]);
    await rejectsWith(a.crm.updateRecordFields({ kind: "contact", id: "003D000000QV9n9IAD", fields: { title: "CTO" } }), "not_found");
    const b = setup([{ status: 400, json: rec.sfMalformedId }]);
    const e = await rejectsWith(b.crm.updateRecordFields({ kind: "contact", id: "003D000000QV9n2", fields: { title: "CTO" } }), "invalid");
    assert.match(e.message, /MALFORMED_ID/);
  });
});

describe("salesforce writes send exactly the expected request", () => {
  it("createNote posts a Note with ParentId, Title and Body", async () => {
    const { crm, mock } = setup([{ status: 201, json: rec.sfCreated }]);
    const res = await crm.createNote({ target: { kind: "account", id: "001D000000IqhSLIAZ" }, body: "Account brief\nFit: STRONG" });
    assert.deepEqual(res, { id: "002D000000AbCdFIAV" });
    const req = mock.requests[0]!;
    assert.equal(req.method, "POST");
    assert.equal(req.url.pathname, "/services/data/v66.0/sobjects/Note");
    assert.deepEqual(req.body, { ParentId: "001D000000IqhSLIAZ", Title: "Account brief", Body: "Account brief\nFit: STRONG" });
  });

  it("updateRecordFields PATCHes the mapped fields and expects 204", async () => {
    const { crm, mock } = setup([{ status: 204 }], { lossReasonField: "Loss_Reason__c" });
    await crm.updateRecordFields({
      kind: "deal",
      id: "006D000000CkLwGIAV",
      fields: { lossReason: "competitor", amount: 52000, closeDate: "2026-12-31" },
    });
    const req = mock.requests[0]!;
    assert.equal(req.method, "PATCH");
    assert.equal(req.url.pathname, "/services/data/v66.0/sobjects/Opportunity/006D000000CkLwGIAV");
    assert.deepEqual(req.body, { Loss_Reason__c: "competitor", Amount: 52000, CloseDate: "2026-12-31" });
  });

  it("writes an account domain to Website", async () => {
    const { crm, mock } = setup([{ status: 204 }]);
    await crm.updateRecordFields({ kind: "account", id: "001D000000IqhSLIAZ", fields: { domain: "https://www.Tallgrass.example/" } });
    assert.deepEqual(mock.requests[0]!.body, { Website: "tallgrass.example" });
  });

  it("refuses fields it cannot write before any request", async () => {
    const { crm, mock } = setup([]);
    await rejectsWith(crm.updateRecordFields({ kind: "contact", id: "003D000000QV9n2IAD", fields: { leadStatus: "Working" } }), "unsupported");
    await rejectsWith(crm.updateRecordFields({ kind: "deal", id: "006D000000CkLwGIAV", fields: { lossReason: "price" } }), "unsupported");
    await rejectsWith(crm.updateRecordFields({ kind: "deal", id: "006D000000CkLwGIAV", fields: { Description: "x" } as never }), "invalid");
    assert.equal(mock.requests.length, 0);
  });

  it("mergeRecords is unsupported over REST", async () => {
    const { crm, mock } = setup([]);
    assert.deepEqual(crm.capabilities.merge, []);
    await rejectsWith(crm.mergeRecords({ kind: "contact", keepId: "003D000000QV9n2IAD", mergeId: "003D000000QV9n3IAD" }), "unsupported");
    assert.equal(mock.requests.length, 0);
  });

  it("setDoNotContact sets the email and call opt-outs on the Contact", async () => {
    const { crm, mock } = setup([{ status: 204 }]);
    await crm.setDoNotContact("003D000000QV9n2IAD");
    const req = mock.requests[0]!;
    assert.equal(req.method, "PATCH");
    assert.equal(req.url.pathname, "/services/data/v66.0/sobjects/Contact/003D000000QV9n2IAD");
    assert.deepEqual(req.body, { HasOptedOutOfEmail: true, DoNotCall: true });
  });

  it("uses SALESFORCE_API_VERSION when given", async () => {
    const { crm, mock } = setup([{ status: 204 }], { apiVersion: "v68.0" });
    await crm.setDoNotContact("003D000000QV9n2IAD");
    assert.equal(mock.requests[0]!.url.pathname, "/services/data/v68.0/sobjects/Contact/003D000000QV9n2IAD");
  });

  it("refuses to build without an https instance URL or any credential", () => {
    const notConfigured = (e: unknown) => e instanceof CrmError && e.code === "not_configured";
    assert.throws(() => createSalesforceConnector({ instanceUrl: "http://x.example", accessToken: "t" }), notConfigured);
    assert.throws(() => createSalesforceConnector({ instanceUrl: INSTANCE }), notConfigured);
  });
});
