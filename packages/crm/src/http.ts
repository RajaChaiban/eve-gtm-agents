// The one HTTP client every REST connector uses: global fetch, a timeout per
// attempt, retries with backoff for 429 and transient failures, and errors
// mapped to CrmError. No runtime dependencies.
//
// Secrets: the auth header is added here and never copied into an error. Any
// secret passed in `secrets` is also scrubbed from error messages, in case a
// CRM echoes it back.

import { CrmError, codeForStatus, type CrmErrorCode } from "./errors.ts";

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export interface HttpOptions {
  provider: string;
  baseUrl: string;
  /** Returns the Authorization header value. Called before every attempt so a refreshed token is used. */
  authorization: () => Promise<string>;
  /** Called once on a 401; return true if credentials were refreshed and the request should be retried. */
  onUnauthorized?: () => Promise<boolean>;
  fetch?: FetchLike;
  /** Per attempt. Default 15000. */
  timeoutMs?: number;
  /** Retries after the first attempt. Default 3. */
  maxRetries?: number;
  /** First backoff step. Default 500. Doubles each retry, plus jitter. */
  baseDelayMs?: number;
  /** A Retry-After longer than this is not waited out: the call fails with rate_limited. Default 30000. */
  maxDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  /** Strings that must never appear in an error message. */
  secrets?: () => readonly string[];
  /** Refine the error code and message from a provider's error body. */
  describeError?: (status: number, body: unknown) => { code?: CrmErrorCode; message?: string; retryable?: boolean };
}

export interface RequestOptions {
  query?: Record<string, string | number | boolean | readonly string[] | undefined>;
  body?: unknown;
  /** Form-encoded body instead of JSON. */
  form?: Record<string, string>;
  /** Extra statuses that mean "no such record" and resolve to null instead of throwing. */
  nullOn404?: boolean;
  /** Skip the Authorization header (token endpoints). */
  noAuth?: boolean;
}

const RETRYABLE_STATUS = new Set([423, 429, 502, 503, 504]);
/** Statuses where the CRM did not act on the request, so even a POST is safe to repeat. */
const NOT_PROCESSED_STATUS = new Set([423, 429]);

export function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Retry-After as seconds (RFC 9110) or an HTTP date. Returns ms, or null when absent or unreadable. */
export function parseRetryAfter(value: string | null, now: number = Date.now()): number | null {
  if (value === null || value.trim() === "") return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.round(seconds * 1000);
  const date = Date.parse(value);
  if (Number.isFinite(date)) return Math.max(0, date - now);
  return null;
}

function scrub(text: string, secrets: readonly string[]): string {
  let out = text;
  for (const secret of secrets) {
    if (secret.length >= 4) out = out.split(secret).join("[redacted]");
  }
  // Belt and braces: anything that looks like a bearer header.
  return out.replace(/Bearer\s+[A-Za-z0-9._!\-~+/=]+/g, "Bearer [redacted]");
}

function buildUrl(baseUrl: string, path: string, query: RequestOptions["query"]): string {
  const url = new URL(path.startsWith("http") ? path : baseUrl.replace(/\/+$/, "") + path);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value === undefined) continue;
    url.searchParams.set(key, Array.isArray(value) ? value.join(",") : String(value));
  }
  return url.toString();
}

export interface HttpClient {
  request<T = unknown>(method: string, path: string, options?: RequestOptions): Promise<T>;
}

export function createHttpClient(options: HttpOptions): HttpClient {
  const doFetch: FetchLike = options.fetch ?? ((input, init) => fetch(input, init));
  const timeoutMs = options.timeoutMs ?? 15_000;
  const maxRetries = options.maxRetries ?? 3;
  const baseDelayMs = options.baseDelayMs ?? 500;
  const maxDelayMs = options.maxDelayMs ?? 30_000;
  const sleep = options.sleep ?? defaultSleep;
  const random = options.random ?? Math.random;
  const secrets = options.secrets ?? (() => []);

  const fail = (code: CrmErrorCode, message: string, status: number | null = null, retryAfterMs: number | null = null) =>
    new CrmError(code, scrub(message, secrets()), { provider: options.provider, status, retryAfterMs });

  const backoff = (attempt: number) => Math.min(maxDelayMs, baseDelayMs * 2 ** attempt + Math.floor(random() * baseDelayMs));

  return {
    async request<T>(method: string, path: string, req: RequestOptions = {}): Promise<T> {
      const url = buildUrl(options.baseUrl, path, req.query);
      const idempotent = method === "GET" || method === "PATCH" || method === "PUT" || method === "DELETE";
      let refreshed = false;

      for (let attempt = 0; ; attempt++) {
        const headers: Record<string, string> = { Accept: "application/json" };
        if (!req.noAuth) headers.Authorization = await options.authorization();
        let body: string | undefined;
        if (req.form) {
          headers["Content-Type"] = "application/x-www-form-urlencoded";
          body = new URLSearchParams(req.form).toString();
        } else if (req.body !== undefined) {
          headers["Content-Type"] = "application/json";
          body = JSON.stringify(req.body);
        }

        let response: Response;
        try {
          response = await doFetch(url, { method, headers, body, signal: AbortSignal.timeout(timeoutMs) });
        } catch (error) {
          const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
          // A POST that timed out may have been applied: do not repeat it.
          if (idempotent && attempt < maxRetries) {
            await sleep(backoff(attempt));
            continue;
          }
          throw fail(
            "unavailable",
            timedOut
              ? `${options.provider} did not answer ${method} ${new URL(url).pathname} within ${timeoutMs} ms.`
              : `Could not reach ${options.provider} (${method} ${new URL(url).pathname}).`,
          );
        }

        if (response.status === 204) return null as T;
        const text = await response.text();
        let parsed: unknown = null;
        if (text !== "") {
          try {
            parsed = JSON.parse(text);
          } catch {
            parsed = text;
          }
        }
        if (response.ok) return parsed as T;

        if (response.status === 404 && req.nullOn404) return null as T;

        if (response.status === 401 && !refreshed && options.onUnauthorized) {
          refreshed = true;
          if (await options.onUnauthorized()) {
            attempt--; // a refresh is not a retry
            continue;
          }
        }

        const described = options.describeError?.(response.status, parsed) ?? {};
        const retryAfterMs = parseRetryAfter(response.headers.get("retry-after"));
        const retryable =
          described.retryable ?? (RETRYABLE_STATUS.has(response.status) && (idempotent || NOT_PROCESSED_STATUS.has(response.status)));
        const code = described.code ?? codeForStatus(response.status);
        const message =
          described.message ??
          `${options.provider} returned HTTP ${response.status} for ${method} ${new URL(url).pathname}.`;

        if (retryable && attempt < maxRetries) {
          const wait = retryAfterMs ?? backoff(attempt);
          if (wait <= maxDelayMs) {
            await sleep(wait);
            continue;
          }
        }
        throw fail(code, message, response.status, retryAfterMs);
      }
    },
  };
}

/** Read every page of a cursor-paged list, stopping at maxItems (default 10000). */
export async function collectAll<T>(
  fetchPage: (cursor: string | undefined) => Promise<{ items: T[]; nextCursor: string | null }>,
  maxItems = 10_000,
): Promise<T[]> {
  const all: T[] = [];
  let cursor: string | undefined;
  do {
    const page = await fetchPage(cursor);
    all.push(...page.items);
    cursor = page.nextCursor ?? undefined;
  } while (cursor !== undefined && all.length < maxItems);
  return all.slice(0, maxItems);
}
