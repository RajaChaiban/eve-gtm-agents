// The seam between the agent and the CRM it reads.
//
// Tools only ever call getCrmProvider(). Today it returns the fixture provider,
// which reads invented data from ./fixtures.ts and contacts nothing. To read a
// real CRM, write another object that implements CrmProvider and return it
// here; no tool or rule changes.

import { fixtureProvider } from "./fixture-provider.ts";
import type { Account, Contact, CrmSnapshot, User } from "./types.ts";

export interface CrmProvider {
  /**
   * Matches anything written like one of this CRM's record ids (case is
   * ignored). The summary check uses it to find ids in free text, so it must
   * not match ordinary words.
   */
  recordIdPattern: RegExp;
  listContacts(): Promise<readonly Contact[]>;
  listAccounts(): Promise<readonly Account[]>;
  /** Every CRM user, active or not, so owners can be checked. */
  listUsers(): Promise<readonly User[]>;
}

export function getCrmProvider(): CrmProvider {
  return fixtureProvider;
}

/** Read everything the rules need in one go. */
export async function loadSnapshot(provider: CrmProvider = getCrmProvider()): Promise<CrmSnapshot> {
  const [contacts, accounts, users] = await Promise.all([
    provider.listContacts(),
    provider.listAccounts(),
    provider.listUsers(),
  ]);
  return { recordIdPattern: provider.recordIdPattern, contacts, accounts, users };
}
