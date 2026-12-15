// Shared checks every connector runs before a write leaves the process, and
// small normalisers used when mapping CRM records.

import { CrmError } from "./errors.ts";
import { RECORD_KINDS, WRITABLE_FIELDS, type Capabilities, type FieldUpdate, type RecordKind } from "./types.ts";

/**
 * Refuse anything outside the allowlist, values of the wrong type, and empty
 * updates. Runs at runtime because the update may come from a model's tool
 * input, where TypeScript types do not hold.
 */
export function checkFieldUpdate(provider: string, update: FieldUpdate, capabilities?: Capabilities): void {
  const invalid = (message: string) => new CrmError("invalid", message, { provider });
  if (!(RECORD_KINDS as readonly string[]).includes(update.kind)) {
    throw invalid(`Unknown record kind "${String(update.kind)}". Allowed: ${RECORD_KINDS.join(", ")}.`);
  }
  if (typeof update.id !== "string" || update.id.trim() === "") throw invalid("A record id is required.");
  const allowed = WRITABLE_FIELDS[update.kind] as readonly string[];
  const blocked = capabilities?.unwritableFields[update.kind] ?? [];
  const entries = Object.entries(update.fields ?? {}).filter(([, value]) => value !== undefined);
  if (entries.length === 0) throw invalid("No fields to update.");
  for (const [field, value] of entries) {
    if (!allowed.includes(field)) {
      throw invalid(`Field "${field}" cannot be written on a ${update.kind}. Allowed: ${allowed.join(", ")}.`);
    }
    if (blocked.includes(field)) {
      throw new CrmError("unsupported", `${provider} cannot write ${update.kind}.${field} through this connector.`, {
        provider,
      });
    }
    if (field === "amount") {
      if (typeof value !== "number" || !Number.isFinite(value)) throw invalid("amount must be a finite number.");
    } else if (typeof value !== "string") {
      throw invalid(`${field} must be a string.`);
    }
    if (field === "closeDate" && !/^\d{4}-\d{2}-\d{2}$/.test(value as string)) {
      throw invalid("closeDate must be YYYY-MM-DD.");
    }
  }
}

export function requireText(provider: string, name: string, value: unknown, max: number): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new CrmError("invalid", `${name} must be non-empty text.`, { provider });
  }
  if (value.length > max) throw new CrmError("invalid", `${name} is longer than ${max} characters.`, { provider });
  return value;
}

export function isRecordKind(value: string): value is RecordKind {
  return (RECORD_KINDS as readonly string[]).includes(value);
}

/** "https://www.Tallgrass.example/about" -> "tallgrass.example". null for blank input. */
export function normalizeDomain(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  let host = value.trim().toLowerCase();
  if (host === "") return null;
  host = host.replace(/^[a-z][a-z0-9+.-]*:\/\//, "");
  host = host.split(/[/?#]/)[0] ?? "";
  host = host.replace(/:\d+$/, "").replace(/^www\./, "").replace(/\.$/, "");
  return host === "" ? null : host;
}

/** A CRM date or datetime as YYYY-MM-DD, or null. Accepts ISO strings and epoch milliseconds. */
export function toIsoDate(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const ms = typeof value === "number" || /^\d+$/.test(String(value)) ? Number(value) : Date.parse(String(value));
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString().slice(0, 10);
}

/** A CRM timestamp as ISO 8601, or null. */
export function toIsoTimestamp(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return `${value}T00:00:00.000Z`;
  const ms = typeof value === "number" || /^\d+$/.test(String(value)) ? Number(value) : Date.parse(String(value));
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString();
}

export function toNumberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function str(value: unknown): string {
  return value === null || value === undefined ? "" : String(value);
}

export function strOrNull(value: unknown): string | null {
  return value === null || value === undefined || value === "" ? null : String(value);
}

export function clampLimit(limit: number | undefined, fallback: number, max: number): number {
  if (limit === undefined || !Number.isFinite(limit)) return fallback;
  return Math.max(1, Math.min(max, Math.floor(limit)));
}
