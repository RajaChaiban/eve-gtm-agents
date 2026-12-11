// The small, typed set of errors every connector throws. Tools can switch on
// `code` and show `message` to the model: messages never contain credentials.

export const CRM_ERROR_CODES = [
  "not_found",
  "unauthorized",
  "rate_limited",
  "invalid",
  "unavailable",
  "unsupported",
  "not_configured",
] as const;
/**
 * not_found: the record or endpoint does not exist (reads return null instead where they can).
 * unauthorized: the token is missing, expired, or lacks a scope/permission (401, 403).
 * rate_limited: the CRM refused for volume and the retries ran out (429, Salesforce REQUEST_LIMIT_EXCEEDED).
 * invalid: the CRM or the connector rejected the input (400, 409, 422, a field outside the allowlist).
 * unavailable: network error, timeout, or 5xx after retries.
 * unsupported: this CRM's API cannot do it (for example a REST merge on Salesforce).
 * not_configured: CRM_PROVIDER names a CRM whose environment variables are missing.
 */
export type CrmErrorCode = (typeof CRM_ERROR_CODES)[number];

export class CrmError extends Error {
  readonly code: CrmErrorCode;
  readonly provider: string;
  /** HTTP status, when the error came from a response. */
  readonly status: number | null;
  /** How long the CRM asked us to wait, when it said. */
  readonly retryAfterMs: number | null;

  constructor(
    code: CrmErrorCode,
    message: string,
    options: { provider: string; status?: number | null; retryAfterMs?: number | null } ,
  ) {
    super(message);
    this.name = "CrmError";
    this.code = code;
    this.provider = options.provider;
    this.status = options.status ?? null;
    this.retryAfterMs = options.retryAfterMs ?? null;
  }

  /** A plain object safe to hand back to the model. */
  toJSON(): { code: CrmErrorCode; provider: string; status: number | null; message: string } {
    return { code: this.code, provider: this.provider, status: this.status, message: this.message };
  }
}

export function isCrmError(value: unknown): value is CrmError {
  return value instanceof CrmError;
}

/** Map an HTTP status to a code. Provider-specific bodies can refine it (see each connector). */
export function codeForStatus(status: number): CrmErrorCode {
  if (status === 401 || status === 403) return "unauthorized";
  if (status === 404) return "not_found";
  if (status === 429) return "rate_limited";
  if (status >= 500 || status === 408 || status === 423) return "unavailable";
  return "invalid";
}
