// Recorded-style responses, shaped like the examples in HubSpot's and
// Salesforce's official API references. All people and companies are invented
// and use .example domains.

// --- HubSpot (CRM v3) ----------------------------------------------------------

export const hsContactsPage1 = {
  results: [
    {
      id: "101",
      properties: {
        firstname: "Priya",
        lastname: "Raman",
        email: "priya.raman@tallgrass.example",
        jobtitle: "VP Engineering",
        phone: "+1 555 0100",
        hubspot_owner_id: "9001",
        hs_lead_status: "IN_PROGRESS",
        hs_email_optout: "false",
        createdate: "2026-02-03T10:15:00.000Z",
        notes_last_updated: "2026-11-20T08:00:00.000Z",
        hs_object_id: "101",
      },
      createdAt: "2026-02-03T10:15:00.000Z",
      updatedAt: "2026-11-20T08:00:00.000Z",
      archived: false,
      associations: { companies: { results: [{ id: "501", type: "contact_to_company" }] } },
    },
    {
      id: "102",
      properties: {
        firstname: "Tom",
        lastname: "Okafor",
        email: "tom@brightloom.example",
        jobtitle: null,
        phone: null,
        hubspot_owner_id: null,
        hs_lead_status: null,
        hs_email_optout: "true",
        createdate: "2026-03-01T00:00:00.000Z",
        notes_last_updated: null,
        hs_object_id: "102",
      },
      createdAt: "2026-03-01T00:00:00.000Z",
      updatedAt: "2026-03-01T00:00:00.000Z",
      archived: false,
    },
  ],
  paging: {
    next: {
      after: "NTI1Cg%3D%3D",
      link: "https://api.hubapi.com/crm/v3/objects/contacts?after=NTI1Cg%3D%3D",
    },
  },
};

export const hsContactsPage2 = {
  results: [
    {
      id: "103",
      properties: { firstname: "Ana", lastname: "Silva", email: "ana@quillon.example", createdate: "2026-04-01T00:00:00.000Z" },
      createdAt: "2026-04-01T00:00:00.000Z",
      updatedAt: "2026-04-01T00:00:00.000Z",
      archived: false,
    },
  ],
};

export const hsDeal = {
  id: "7001",
  properties: {
    dealname: "Tallgrass - Platform",
    amount: "48000",
    dealstage: "closedlost",
    pipeline: "default",
    closedate: "2026-10-15T00:00:00.000Z",
    hubspot_owner_id: "9001",
    createdate: "2026-05-01T12:00:00.000Z",
    notes_last_updated: "2026-10-14T09:30:00.000Z",
    hs_is_closed: "true",
    hs_is_closed_won: "false",
    closed_lost_reason: "Went with a competitor on price",
    hs_object_id: "7001",
  },
  createdAt: "2026-05-01T12:00:00.000Z",
  updatedAt: "2026-10-15T00:00:00.000Z",
  archived: false,
  associations: { companies: { results: [{ id: "501", type: "deal_to_company" }] } },
};

export const hsOwnersActive = {
  results: [
    {
      id: "9001",
      email: "dana.lee@harbor.example",
      type: "PERSON",
      firstName: "Dana",
      lastName: "Lee",
      userId: 123,
      createdAt: "2025-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      archived: false,
      teams: [{ id: "1", name: "AE", primary: true }],
    },
  ],
  paging: { next: { after: "1" } },
};
export const hsOwnersActive2 = {
  results: [
    {
      id: "9002",
      email: "sam.ortiz@harbor.example",
      type: "PERSON",
      firstName: "Sam",
      lastName: "Ortiz",
      createdAt: "2025-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      archived: false,
    },
  ],
};
export const hsOwnersArchived = {
  results: [
    {
      id: "9003",
      email: "former.rep@harbor.example",
      type: "PERSON",
      firstName: "Former",
      lastName: "Rep",
      createdAt: "2024-01-01T00:00:00.000Z",
      updatedAt: "2026-06-01T00:00:00.000Z",
      archived: true,
    },
  ],
};

export const hsContactWithEngagements = {
  id: "101",
  properties: { hs_object_id: "101" },
  createdAt: "2026-02-03T10:15:00.000Z",
  updatedAt: "2026-11-20T08:00:00.000Z",
  archived: false,
  associations: {
    emails: { results: [{ id: "3001", type: "contact_to_email" }, { id: "3002", type: "contact_to_email" }] },
    calls: { results: [{ id: "4001", type: "contact_to_call" }] },
    notes: { results: [{ id: "5001", type: "contact_to_note" }] },
  },
};

export const hsEmailsBatch = {
  status: "COMPLETE",
  results: [
    {
      id: "3001",
      properties: {
        hs_timestamp: "2026-11-01T09:00:00.000Z",
        hs_email_subject: "Harbor intro",
        hs_email_text: "Hi Priya, following up on the deploy pipeline.",
        hs_email_direction: "EMAIL",
        hubspot_owner_id: "9001",
      },
      createdAt: "2026-11-01T09:00:00.000Z",
      updatedAt: "2026-11-01T09:00:00.000Z",
      archived: false,
    },
    {
      id: "3002",
      properties: {
        hs_timestamp: "2026-11-03T15:30:00.000Z",
        hs_email_subject: "RE: Harbor intro",
        hs_email_text: "Thanks, can we talk next week?",
        hs_email_direction: "INCOMING_EMAIL",
        hubspot_owner_id: "9001",
      },
      createdAt: "2026-11-03T15:30:00.000Z",
      updatedAt: "2026-11-03T15:30:00.000Z",
      archived: false,
    },
  ],
  startedAt: "2026-12-10T00:00:00.000Z",
  completedAt: "2026-12-10T00:00:00.100Z",
};

export const hsCallsBatch = {
  status: "COMPLETE",
  results: [
    {
      id: "4001",
      properties: {
        hs_timestamp: "2026-11-05T16:00:00.000Z",
        hs_call_title: "Discovery call",
        hs_call_body: "<p>Talked about <b>preview deploys</b>.</p>",
        hs_call_direction: "OUTBOUND",
        hubspot_owner_id: "9001",
      },
      createdAt: "2026-11-05T16:00:00.000Z",
      updatedAt: "2026-11-05T16:00:00.000Z",
      archived: false,
    },
  ],
};

export const hsNotesBatch = {
  status: "COMPLETE",
  results: [
    {
      id: "5001",
      properties: { hs_timestamp: "2026-10-01T00:00:00.000Z", hs_note_body: "Met at a meetup &amp; swapped cards.", hubspot_owner_id: null },
      createdAt: "2026-10-01T00:00:00.000Z",
      updatedAt: "2026-10-01T00:00:00.000Z",
      archived: false,
    },
  ],
};

export const hsRateLimited = {
  status: "error",
  message: "You have reached your ten_secondly_rolling limit.",
  errorType: "RATE_LIMIT",
  correlationId: "c9a1f0de-0000-4000-8000-000000000001",
  policyName: "TEN_SECONDLY_ROLLING",
};

export const hsUnauthorized = {
  status: "error",
  message: "Authentication credentials not found.",
  correlationId: "c9a1f0de-0000-4000-8000-000000000002",
  category: "INVALID_AUTHENTICATION",
};

export const hsNotFound = {
  status: "error",
  message: "Object not found.  objectId are usually numeric.",
  correlationId: "c9a1f0de-0000-4000-8000-000000000003",
  category: "OBJECT_NOT_FOUND",
};

// --- Salesforce (REST API) -------------------------------------------------------

export const sfContactsPage1 = {
  totalSize: 3,
  done: false,
  nextRecordsUrl: "/services/data/v66.0/query/01gD0000002HU6KIAW-2000",
  records: [
    {
      attributes: { type: "Contact", url: "/services/data/v66.0/sobjects/Contact/003D000000QV9n2IAD" },
      Id: "003D000000QV9n2IAD",
      FirstName: "Priya",
      LastName: "Raman",
      Email: "priya.raman@tallgrass.example",
      Title: "VP Engineering",
      Phone: "+1 555 0100",
      AccountId: "001D000000IqhSLIAZ",
      OwnerId: "005D0000001KyEIIA0",
      HasOptedOutOfEmail: false,
      DoNotCall: false,
      CreatedDate: "2026-02-03T10:15:00.000+0000",
      LastActivityDate: "2026-11-20",
    },
    {
      attributes: { type: "Contact", url: "/services/data/v66.0/sobjects/Contact/003D000000QV9n3IAD" },
      Id: "003D000000QV9n3IAD",
      FirstName: null,
      LastName: "Okafor",
      Email: "tom@brightloom.example",
      Title: null,
      Phone: null,
      AccountId: null,
      OwnerId: "005D0000001KyEIIA0",
      HasOptedOutOfEmail: true,
      DoNotCall: false,
      CreatedDate: "2026-03-01T00:00:00.000+0000",
      LastActivityDate: null,
    },
  ],
};

export const sfContactsPage2 = {
  totalSize: 3,
  done: true,
  records: [
    {
      attributes: { type: "Contact", url: "/services/data/v66.0/sobjects/Contact/003D000000QV9n4IAD" },
      Id: "003D000000QV9n4IAD",
      FirstName: "Ana",
      LastName: "Silva",
      Email: "ana@quillon.example",
      Title: "CTO",
      Phone: null,
      AccountId: "001D000000IqhSMIAZ",
      OwnerId: "005D0000001KyEJIA0",
      HasOptedOutOfEmail: false,
      DoNotCall: true,
      CreatedDate: "2026-04-01T00:00:00.000+0000",
      LastActivityDate: null,
    },
  ],
};

export const sfOpportunity = {
  totalSize: 1,
  done: true,
  records: [
    {
      attributes: { type: "Opportunity", url: "/services/data/v66.0/sobjects/Opportunity/006D000000CkLwGIAV" },
      Id: "006D000000CkLwGIAV",
      Name: "Tallgrass - Platform",
      AccountId: "001D000000IqhSLIAZ",
      OwnerId: "005D0000001KyEIIA0",
      StageName: "Closed Lost",
      Amount: 48000,
      CloseDate: "2026-10-15",
      CreatedDate: "2026-05-01T12:00:00.000+0000",
      LastActivityDate: "2026-10-14",
      IsClosed: true,
      IsWon: false,
      Loss_Reason__c: "Competitor",
    },
  ],
};

export const sfAccountsByWebsite = {
  totalSize: 2,
  done: true,
  records: [
    {
      attributes: { type: "Account", url: "/services/data/v66.0/sobjects/Account/001D000000IqhSLIAZ" },
      Id: "001D000000IqhSLIAZ",
      Name: "Tallgrass Software",
      Website: "https://www.tallgrass.example/",
      Industry: "Software",
      NumberOfEmployees: 420,
      OwnerId: "005D0000001KyEIIA0",
      CreatedDate: "2025-06-01T00:00:00.000+0000",
      LastActivityDate: "2026-11-20",
    },
    {
      attributes: { type: "Account", url: "/services/data/v66.0/sobjects/Account/001D000000IqhSNIAZ" },
      Id: "001D000000IqhSNIAZ",
      Name: "Not Tallgrass",
      Website: "shop.tallgrass.example.other",
      Industry: "Retail",
      NumberOfEmployees: null,
      OwnerId: "005D0000001KyEIIA0",
      CreatedDate: "2025-06-01T00:00:00.000+0000",
      LastActivityDate: null,
    },
  ],
};

export const sfUsers = {
  totalSize: 2,
  done: true,
  records: [
    {
      attributes: { type: "User", url: "/services/data/v66.0/sobjects/User/005D0000001KyEIIA0" },
      Id: "005D0000001KyEIIA0",
      Name: "Dana Lee",
      Email: "dana.lee@harbor.example",
      IsActive: true,
    },
    {
      attributes: { type: "User", url: "/services/data/v66.0/sobjects/User/005D0000001KyEKIA0" },
      Id: "005D0000001KyEKIA0",
      Name: "Former Rep",
      Email: "former.rep@harbor.example",
      IsActive: false,
    },
  ],
};

export const sfTasks = {
  totalSize: 2,
  done: true,
  records: [
    {
      attributes: { type: "Task", url: "/services/data/v66.0/sobjects/Task/00TD000000A1b2cMAB" },
      Id: "00TD000000A1b2cMAB",
      Subject: "Email: Harbor intro",
      Description: "Hi Priya, following up on the deploy pipeline.",
      TaskSubtype: "Email",
      CallType: null,
      ActivityDate: "2026-11-01",
      CreatedDate: "2026-11-01T09:00:00.000+0000",
      OwnerId: "005D0000001KyEIIA0",
    },
    {
      attributes: { type: "Task", url: "/services/data/v66.0/sobjects/Task/00TD000000A1b2dMAB" },
      Id: "00TD000000A1b2dMAB",
      Subject: "Call",
      Description: "Discovery call: preview deploys.",
      TaskSubtype: "Call",
      CallType: "Outbound",
      ActivityDate: "2026-11-05",
      CreatedDate: "2026-11-05T16:00:00.000+0000",
      OwnerId: "005D0000001KyEIIA0",
    },
  ],
};

export const sfNotes = {
  totalSize: 1,
  done: true,
  records: [
    {
      attributes: { type: "Note", url: "/services/data/v66.0/sobjects/Note/002D000000AbCdEIAV" },
      Id: "002D000000AbCdEIAV",
      Title: "Meetup",
      Body: "Met at a meetup.",
      CreatedDate: "2026-10-01T00:00:00.000+0000",
      OwnerId: "005D0000001KyEIIA0",
    },
  ],
};

export const sfEmpty = { totalSize: 0, done: true, records: [] };

export const sfInvalidSession = [{ message: "Session expired or invalid", errorCode: "INVALID_SESSION_ID" }];
export const sfRequestLimit = [{ message: "TotalRequests Limit exceeded.", errorCode: "REQUEST_LIMIT_EXCEEDED" }];
export const sfNotFound = [{ errorCode: "NOT_FOUND", message: "The requested resource does not exist" }];
export const sfMalformedId = [
  { message: "Contact ID: id value of incorrect type: 003D000000QV9n2", errorCode: "MALFORMED_ID", fields: ["Id"] },
];
export const sfCreated = { id: "002D000000AbCdFIAV", errors: [], success: true };
export const sfToken = {
  access_token: "00DD0000000FAKE!fresh.token.value",
  signature: "c2lnbmF0dXJl",
  scope: "api",
  instance_url: "https://harbor-test.my.salesforce.com",
  id: "https://login.salesforce.com/id/00DD0000000FAKE/005D0000001KyEIIA0",
  token_type: "Bearer",
  issued_at: "1765324800000",
};
