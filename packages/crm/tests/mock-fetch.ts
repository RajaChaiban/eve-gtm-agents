// A scripted fetch for tests: each call takes the next queued response and is
// recorded, so a test can assert on exactly what was sent. No network.

import type { FetchLike } from "../src/http.ts";

export interface RecordedRequest {
  method: string;
  url: URL;
  headers: Record<string, string>;
  /** Parsed JSON body, or the form fields for a form-encoded body, or null. */
  body: unknown;
}

export type Scripted =
  | { status: number; json?: unknown; headers?: Record<string, string> }
  | { hang: true }
  | { networkError: true };

export interface MockFetch {
  fetch: FetchLike;
  requests: RecordedRequest[];
  /** Responses not yet used. A test should end with none left. */
  remaining(): number;
}

export function mockFetch(script: Scripted[]): MockFetch {
  const queue = [...script];
  const requests: RecordedRequest[] = [];
  const fetch: FetchLike = async (input, init) => {
    const headers = { ...(init.headers as Record<string, string>) };
    let body: unknown = null;
    if (typeof init.body === "string") {
      body =
        headers["Content-Type"] === "application/x-www-form-urlencoded"
          ? Object.fromEntries(new URLSearchParams(init.body))
          : JSON.parse(init.body);
    }
    requests.push({ method: init.method ?? "GET", url: new URL(input), headers, body });
    const next = queue.shift();
    if (next === undefined) throw new Error(`Unexpected request: ${init.method} ${input}`);
    if ("hang" in next) {
      return new Promise<Response>((_, reject) => {
        init.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      });
    }
    if ("networkError" in next) throw new TypeError("fetch failed");
    const text = next.json === undefined ? null : JSON.stringify(next.json);
    return new Response(next.status === 204 ? null : text, {
      status: next.status,
      headers: { "content-type": "application/json", ...next.headers },
    });
  };
  return { fetch, requests, remaining: () => queue.length };
}

/** A sleep that records the waits instead of waiting. */
export function fakeSleep(): { sleep: (ms: number) => Promise<void>; waits: number[] } {
  const waits: number[] = [];
  return { waits, sleep: async (ms) => void waits.push(ms) };
}
