# @gtm/crm

One `CrmConnector` interface for the GTM agents, with three implementations:

| `CRM_PROVIDER` | What it talks to |
|---|---|
| unset or `fixture` | Nothing. An in-memory connector for tests and the default. |
| `hubspot` | HubSpot CRM v3 REST API, with a private-app access token. |
| `salesforce` | Salesforce REST API, with an access token or the client-credentials flow. |

Agents call `getCrmConnector()` and never see which CRM is behind it. **Status:** the package is
built and tested, but no agent uses it yet. Each agent is wired to it in its own change. Until
then, every agent still reads its fixture files and writes to the local outbox, whatever
`CRM_PROVIDER` says.

```ts
import { getCrmConnector, isCrmError } from "@gtm/crm";

const crm = getCrmConnector(); // reads CRM_PROVIDER from process.env
const contact = await crm.findContactByEmail("priya.raman@tallgrass.example");
```

## The interface

Reads never throw for "not found": `get*` and `find*` return `null` or `[]`.

| Method | What it does |
|---|---|
| `listUsers()` | Every user who can own records, with an `active` flag (HubSpot owners, archived included; Salesforce `User.IsActive`). |
| `listContacts({cursor, limit})` | One page of contacts. Pass `nextCursor` back for the next page. |
| `listAccounts({cursor, limit})` | One page of accounts (HubSpot companies). |
| `listDeals({cursor, limit, accountId})` | One page of deals (Salesforce opportunities), optionally for one account. |
| `getContact(id)` / `getAccount(id)` / `getDeal(id)` | One record, or null. |
| `findContactByEmail(email)` | Exact email match, or null. |
| `findAccountsByDomain(domain)` | Accounts whose domain is this host name (scheme, `www.` and case ignored). |
| `listActivities(record, {kinds, limit})` | Emails, calls, notes and meetings on one record, newest first, as plain text. |
| `createNote({target, body, title})` | **Write.** Attach a note to a contact, account or deal. |
| `updateRecordFields({kind, id, fields})` | **Write.** Set fields from a fixed allowlist (below). Anything else is refused before a request is sent. |
| `mergeRecords({kind, keepId, mergeId})` | **Write.** Merge two contacts or two accounts. `unsupported` on Salesforce. |
| `setDoNotContact(contactId)` | **Write.** Opt a contact out of email (and calls on Salesforce). It never clears an opt-out. |

`capabilities` says what a connector cannot do (`merge: []` on Salesforce, unwritable fields), so
a tool can check before asking a person to approve something that would fail.

Writable fields:

| Kind | Fields |
|---|---|
| contact | `firstName`, `lastName`, `email`, `title`, `phone`, `ownerId`, `leadStatus` (HubSpot only) |
| account | `name`, `domain`, `industry`, `ownerId` |
| deal | `name`, `stage`, `amount`, `closeDate` (YYYY-MM-DD), `ownerId`, `lossReason` |

There is no generic "send any request" method, on purpose. The connector does not ask for
approval itself: tools must keep `approval: always()` around every write, as CONTRIBUTING.md says.

Every failure is a `CrmError` with a `code`: `not_found`, `unauthorized` (401, 403, missing
scope), `rate_limited` (429 after retries, or Salesforce's daily `REQUEST_LIMIT_EXCEEDED`),
`invalid` (400, 409, a field outside the allowlist), `unavailable` (network, timeout, 5xx after
retries), `unsupported`, and `not_configured`. Messages never contain a token or secret: the
HTTP layer scrubs them even if the CRM echoes one back.

Retries: each attempt times out after 15 s (`CRM_TIMEOUT_MS`). Reads and PATCHes are retried up
to 3 times (`CRM_MAX_RETRIES`) on 423, 429, 502, 503, 504, network errors and timeouts, with
exponential backoff and jitter, or after the `Retry-After` the CRM sends (when it is 30 s or
less). A POST is retried only on 423 and 429, where the CRM did not act on it, so a note is never
created twice.

## Connect HubSpot

1. In HubSpot, create a private app (HubSpot's developer docs, "Private apps", show where it is
   in your account) and open its access token.
2. Give it these scopes:
   - `crm.objects.contacts.read`, `crm.objects.contacts.write`
   - `crm.objects.companies.read`, `crm.objects.companies.write`
   - `crm.objects.deals.read`, `crm.objects.deals.write`
   - `crm.objects.owners.read`
   - `communication_preferences.read_write` (only for `setDoNotContact`)
   Notes, emails, calls and meetings are CRM objects associated with contacts, companies and
   deals. If HubSpot answers 403 when reading or creating them, the error message usually names the
   missing scope; add it to the app.
3. Copy the access token into `.env.local`:

```sh
CRM_PROVIDER=hubspot
HUBSPOT_ACCESS_TOKEN=pat-...
# optional: a custom deal property for loss reasons (default closed_lost_reason)
HUBSPOT_LOSS_REASON_PROPERTY=closed_lost_reason
```

Mapping notes: `stage` is HubSpot's internal stage id (for example `closedlost`), not its label;
`status` comes from `hs_is_closed` and `hs_is_closed_won`; `lastActivityAt` is
`notes_last_updated`; `doNotContact` is `hs_email_optout`; a contact's `accountId` is its first
associated company.

**HubSpot versioning.** HubSpot has moved to date-versioned APIs (`/crm/objects/2026-03/...`) and
says the numbered paths (`/crm/v3/...`, `/communication-preferences/v4/...`) stop being supported
in September 2027. This connector uses the v3 paths. They are built in a few helpers at the top of
`src/connectors/hubspot.ts`, so the switch is one place.

## Connect Salesforce

1. Use your org's **My Domain** URL as `SALESFORCE_INSTANCE_URL`, for example
   `https://yourdomain.my.salesforce.com`.
2. Get a token, either way:
   - **Quick, for trying it out:** with the Salesforce CLI, `sf org login web`, then
     `sf org display --target-org <alias>` prints an access token. It expires with the session;
     the connector reports `unauthorized` when it does.
   - **For a long-running deployment:** create an External Client App (or Connected App) with
     OAuth enabled, the `api` scope, and **Enable Client Credentials Flow**, and choose a
     **Run As** user. Put its consumer key and secret in `SALESFORCE_CLIENT_ID` and
     `SALESFORCE_CLIENT_SECRET`. The connector fetches a token from
     `<instance>/services/oauth2/token` and fetches a new one after a 401.
3. The Run As (or logged-in) user needs read and edit access to Contact, Account, Opportunity,
   Task, Event and Note, and to the fields listed in `src/connectors/salesforce.ts`.

```sh
CRM_PROVIDER=salesforce
SALESFORCE_INSTANCE_URL=https://yourdomain.my.salesforce.com
SALESFORCE_ACCESS_TOKEN=00D...          # or the two lines below
SALESFORCE_CLIENT_ID=
SALESFORCE_CLIENT_SECRET=
SALESFORCE_API_VERSION=v66.0            # optional
SALESFORCE_LOSS_REASON_FIELD=Loss_Reason__c   # optional; Salesforce has no standard field
```

Salesforce limits:

- **No merge.** The REST API has no merge resource (merge is a SOAP call), so `mergeRecords`
  throws `unsupported` and `capabilities.merge` is empty.
- **Leads are not covered.** Only the Contact object is read and written; `leadStatus` is null and
  not writable.
- **Emails and calls are Tasks** (`TaskSubtype` Email or Call); meetings are Events; notes are
  classic `Note` records. Orgs that use Enhanced Email (`EmailMessage`) or Enhanced Notes
  (`ContentNote`) only will see fewer activities, and `createNote` fails if classic notes are off.
- `listContacts` and friends return Salesforce's own page size (up to 2,000); `limit` is ignored.

## Add another CRM

1. Copy `src/connectors/TEMPLATE.ts` to `src/connectors/<yourcrm>.ts` and fill in the methods.
   Use `createHttpClient` from `src/http.ts` for retries, timeouts, error mapping and secret
   scrubbing, and call `checkFieldUpdate` before any update.
2. Add its definition to `CONNECTORS` in `src/registry.ts` (one import, one line). Its
   `missingEnv` lists the variables it needs; `getCrmConnector` reports them by name.
3. Add tests with a mocked fetch, like `tests/hubspot.test.ts`.

## Tests

```sh
node --test packages/crm/tests/*.test.ts
```

No network: `tests/mock-fetch.ts` scripts each response and records each request.
`tests/recorded.ts` holds responses shaped like the examples in HubSpot's and Salesforce's API
references, with invented `.example` data.

**Tested:** field mapping for contacts, companies/accounts, deals/opportunities, owners/users
and activities; pagination (HubSpot `paging.next.after`, Salesforce `nextRecordsUrl`); 429 retry
with `Retry-After` and with backoff; give-up after retries; 401, 403, 404, 400; timeouts;
Salesforce token refresh with client credentials; SOQL escaping; that every write sends exactly
the expected method, path and body; that fields outside the allowlist are refused before any
request; that no error message contains a token or secret; the env-var checks in
`getCrmConnector`; and the template connector.

**Not tested:** any call against a real HubSpot portal or Salesforce org. Response shapes come
from the official docs, not from live traffic. In particular, unverified against a live account:
HubSpot's `hs_email_optout`, `hs_is_closed`, `hs_is_closed_won`, `closed_lost_reason` and
meeting property names; whether HubSpot pages inline associations beyond the first page (only the
first page is read); and the exact Salesforce `TaskSubtype` values in a given org.

## Using it from an agent

The root `package.json` lists `packages/*` as npm workspaces, so `npm install` links the package
at `node_modules/@gtm/crm`, and agents import it by name. eve bundles it from TypeScript source:
`(cd agents/lead-qualifier && npx eve build)` with a tool importing `@gtm/crm` put the connector
code inline in `.output/server/_chunks/node-server.mjs`. In tests and tools, import from
`"@gtm/crm"`; inside this package, use relative imports with `.ts` extensions.
