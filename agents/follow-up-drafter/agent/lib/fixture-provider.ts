// Fixture implementation of ThreadProvider. Reads ./fixtures.ts only.

import { FIXTURE_TODAY, THREADS } from "./fixtures.ts";
import type { ThreadProvider } from "./providers.ts";
import { parseDay } from "./rules.ts";

/**
 * The fixture clock. It is fixed, because the fixture threads have fixed dates:
 * with the real date every thread would be months old. Set HARBOR_TODAY
 * (YYYY-MM-DD) to try another day; a value that is not a date is ignored.
 */
export function fixtureToday(override: string | undefined = process.env.HARBOR_TODAY): string {
  return override !== undefined && parseDay(override) !== null ? override.trim() : FIXTURE_TODAY;
}

export const fixtureProvider: ThreadProvider = {
  async getThread(email) {
    // Own keys only: "constructor" or "__proto__" must not reach Object.prototype.
    const key = email.trim().toLowerCase();
    return Object.hasOwn(THREADS, key) ? THREADS[key]! : null;
  },
  today() {
    return fixtureToday();
  },
};
