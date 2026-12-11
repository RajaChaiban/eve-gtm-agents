// Fixture implementation of CrmProvider. Reads ./fixtures.ts only.

import { ACCOUNTS, CONTACTS, USERS } from "./fixtures.ts";
import type { CrmProvider } from "./providers.ts";

export const fixtureProvider: CrmProvider = {
  // Fixture ids look like c_201 (contact) and a_101 (account).
  recordIdPattern: /\b[ac]_\d+\b/,
  async listContacts() {
    return CONTACTS;
  },
  async listAccounts() {
    return ACCOUNTS;
  },
  async listUsers() {
    return USERS;
  },
};
