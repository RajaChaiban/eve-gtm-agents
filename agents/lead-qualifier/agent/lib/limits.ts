// Limits that keep one session cheap and its outputs tidy. Pure helpers plus two
// small in-process maps; tested in tests/limits.test.ts.

/** How many lookups one session may make. One message is one lead, so these are generous. */
export const SESSION_LIMITS = {
  /** enrich_lead calls per session. A model looping on enrichment (or told to by a message) stops here. */
  enrichCalls: 3,
  /** research_company calls per session. Each may cost an enrichment-API credit. */
  researchCalls: 3,
} as const;

/** Upper bounds on text that enters or leaves the agent. */
export const TEXT_LIMITS = {
  /** A CRM or enrichment field shown to the model (name, title, industry). */
  field: 200,
  /** A research summary shown to the model. */
  summary: 800,
  /** Items in one research list (news, tech, hiring). */
  listItems: 10,
  /** One recorded reason. */
  reason: 300,
} as const;

/**
 * Counts distinct calls per session. A replayed step (same callId) is not
 * counted twice. Remembers at most `maxSessions` sessions, oldest dropped
 * first, so a long-running server does not grow without bound.
 */
export function createCallBudget(max: number, maxSessions = 1000) {
  const seen = new Map<string, Set<string>>();
  return {
    /** True when this call may run. */
    take(sessionId: string, callId: string): boolean {
      let calls = seen.get(sessionId);
      if (!calls) {
        if (seen.size >= maxSessions) seen.delete(seen.keys().next().value as string);
        calls = new Set();
        seen.set(sessionId, calls);
      }
      if (calls.has(callId)) return true;
      if (calls.size >= max) return false;
      calls.add(callId);
      return true;
    },
  };
}

/** A small time-limited cache. Failed lookups are not kept. */
export function createTtlCache<T>(ttlMs: number, maxEntries = 500, now: () => number = Date.now) {
  const entries = new Map<string, { at: number; value: Promise<T> }>();
  return {
    get(key: string, load: () => Promise<T>): Promise<T> {
      const hit = entries.get(key);
      if (hit && now() - hit.at < ttlMs) return hit.value;
      if (entries.size >= maxEntries) entries.delete(entries.keys().next().value as string);
      const value = load();
      entries.set(key, { at: now(), value });
      value.catch(() => {
        if (entries.get(key)?.value === value) entries.delete(key);
      });
      return value;
    },
    clear(): void {
      entries.clear();
    },
  };
}

// Control characters other than tab and newline, zero-width characters and
// direction overrides: they can hide or reorder text a person reads.
const HIDDEN_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F​-‏‪-‮⁠-⁤﻿]/g;

/**
 * Text from a data source, made safe to show the model: hidden characters
 * removed, white space collapsed to one line, cut to `max` characters.
 * It does not make the text trustworthy; the instructions treat it as data.
 */
export function cleanText(value: unknown, max: number = TEXT_LIMITS.field): string {
  if (typeof value !== "string") return "";
  const flat = value.replace(HIDDEN_CHARS, "").replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}

export function hasHiddenChars(value: string): boolean {
  HIDDEN_CHARS.lastIndex = 0;
  return HIDDEN_CHARS.test(value);
}

/** A cleaned list: non-empty strings only, at most `maxItems`, each cut to `maxLength`. */
export function cleanList(value: unknown, maxItems: number = TEXT_LIMITS.listItems, maxLength = 120): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => cleanText(item, maxLength))
    .filter((item) => item !== "")
    .slice(0, maxItems);
}
