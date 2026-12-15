// Optional reply source: one message from a Gmail mailbox, by Gmail message id.
// Selected with REPLY_TRIAGE_MAIL_PROVIDER=gmail. Global fetch only.
//
// Gmail API, as documented by Google:
// - GET https://gmail.googleapis.com/gmail/v1/users/{userId}/messages/{id}?format=full
//   (scope gmail.readonly is enough). The Message has internalDate (epoch ms, as a
//   string) and payload: a MessagePart with headers [{name, value}], mimeType,
//   body.data (base64url) and child parts.
// - Access tokens expire. With a refresh token, a new one comes from
//   POST https://oauth2.googleapis.com/token (form: client_id, client_secret,
//   refresh_token, grant_type=refresh_token), whose JSON has access_token.
//
// Errors are CrmError objects with provider "gmail", so the tools describe them
// the same way as CRM errors (see describeError in crm.ts). No token is ever put
// in an error.

import { CrmError } from "@gtm/crm";
import type { Env, FetchLike } from "@gtm/crm";
import type { Reply } from "./types.ts";

const API = "https://gmail.googleapis.com/gmail/v1";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const PROVIDER = "gmail";

/** Longest body handed to the rules. The model reads the inbound message, not this. */
export const MAX_BODY_CHARS = 20_000;

/** Only the headers the rules read (automatic-reply detection). Everything else is dropped. */
const KEPT_HEADERS = ["auto-submitted", "x-autoreply", "x-autorespond", "precedence"];

export interface GmailConfig {
  accessToken?: string;
  clientId?: string;
  clientSecret?: string;
  refreshToken?: string;
  /** Default "me": the account the token belongs to. */
  userId?: string;
  timeoutMs?: number;
  fetch?: FetchLike;
}

interface GmailHeader {
  name?: string;
  value?: string;
}
interface GmailPart {
  mimeType?: string;
  filename?: string;
  headers?: GmailHeader[];
  body?: { data?: string; attachmentId?: string };
  parts?: GmailPart[];
}
export interface GmailMessage {
  id?: string;
  internalDate?: string;
  payload?: GmailPart;
}

/** The address inside "Name <addr@x>" or a bare address, lower case; "" when none. */
export function addressOf(header: string | undefined): string {
  if (header === undefined) return "";
  const angled = /<([^<>\s@]+@[^<>\s@]+)>/.exec(header);
  const bare = /([^\s<>"',;:@]+@[^\s<>"',;:@]+\.[^\s<>"',;:@]+)/.exec(header);
  return (angled?.[1] ?? bare?.[1] ?? "").trim().toLowerCase();
}

function decode(data: string | undefined): string {
  return data === undefined ? "" : Buffer.from(data, "base64url").toString("utf8");
}

function findPart(part: GmailPart | undefined, mimeType: string): GmailPart | null {
  if (part === undefined) return null;
  const isAttachment = (part.filename ?? "") !== "" || part.body?.attachmentId !== undefined;
  if (!isAttachment && part.mimeType?.toLowerCase() === mimeType && part.body?.data !== undefined) return part;
  for (const child of part.parts ?? []) {
    const found = findPart(child, mimeType);
    if (found !== null) return found;
  }
  return null;
}

/** A crude HTML-to-text for messages with no text/plain part. Keeps line breaks and ">" quotes readable. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>|<\/(p|div|li|tr|blockquote)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

/** A Gmail message as a Reply. Pure; tested with recorded shapes. */
export function messageToReply(message: GmailMessage, requestedId: string): Reply {
  const headerList = message.payload?.headers ?? [];
  const header = (name: string) => headerList.find((h) => h.name?.toLowerCase() === name)?.value;
  const headers: Record<string, string> = {};
  for (const h of headerList) {
    const name = h.name?.toLowerCase();
    if (name !== undefined && KEPT_HEADERS.includes(name) && h.value !== undefined) headers[name] = h.value;
  }
  const plain = findPart(message.payload, "text/plain");
  const html = plain === null ? findPart(message.payload, "text/html") : null;
  let body = plain !== null ? decode(plain.body?.data) : html !== null ? htmlToText(decode(html.body?.data)) : "";
  body = body.replace(/\r\n?/g, "\n");
  if (body.length > MAX_BODY_CHARS) body = body.slice(0, MAX_BODY_CHARS);
  const millis = Number(message.internalDate);
  return {
    id: message.id ?? requestedId,
    from: addressOf(header("from")),
    to: addressOf(header("to")),
    subject: (header("subject") ?? "").slice(0, 500),
    receivedAt: Number.isFinite(millis) && millis > 0 ? new Date(millis).toISOString() : "",
    headers,
    body,
  };
}

function codeFor(status: number): CrmError["code"] {
  if (status === 401 || status === 403) return "unauthorized";
  if (status === 404) return "not_found";
  if (status === 429) return "rate_limited";
  if (status >= 500 || status === 408) return "unavailable";
  return "invalid";
}

/** Gmail message ids are short hex strings. Anything else is refused before a request is made. */
export const GMAIL_ID = /^[A-Za-z0-9_-]{1,64}$/;

export function gmailReplySource(config: GmailConfig): { getReply(replyId: string): Promise<Reply | null> } {
  const doFetch: FetchLike = config.fetch ?? ((input, init) => fetch(input, init));
  const timeoutMs = config.timeoutMs ?? 15_000;
  const userId = encodeURIComponent(config.userId?.trim() || "me");
  const canRefresh = Boolean(config.clientId && config.refreshToken);
  let token = config.accessToken?.trim() || null;

  async function call(url: string, init: RequestInit): Promise<Response> {
    try {
      return await doFetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    } catch {
      throw new CrmError("unavailable", "Gmail could not be reached (network error or timeout).", { provider: PROVIDER });
    }
  }

  async function refresh(): Promise<void> {
    const form = new URLSearchParams({
      client_id: config.clientId ?? "",
      refresh_token: config.refreshToken ?? "",
      grant_type: "refresh_token",
    });
    if (config.clientSecret) form.set("client_secret", config.clientSecret);
    const response = await call(TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    });
    if (!response.ok) {
      throw new CrmError(codeFor(response.status), `Gmail token refresh failed with HTTP ${response.status}.`, {
        provider: PROVIDER,
        status: response.status,
      });
    }
    const json = (await response.json()) as { access_token?: unknown };
    if (typeof json.access_token !== "string" || json.access_token === "") {
      throw new CrmError("unauthorized", "Gmail token refresh returned no access token.", { provider: PROVIDER });
    }
    token = json.access_token;
  }

  return {
    async getReply(replyId) {
      const id = replyId.trim();
      if (!GMAIL_ID.test(id)) return null;
      if (token === null) {
        if (!canRefresh) {
          throw new CrmError("not_configured", "Gmail needs GMAIL_ACCESS_TOKEN or GMAIL_CLIENT_ID+GMAIL_REFRESH_TOKEN.", { provider: PROVIDER });
        }
        await refresh();
      }
      const url = `${API}/users/${userId}/messages/${encodeURIComponent(id)}?format=full`;
      let response = await call(url, { method: "GET", headers: { authorization: `Bearer ${token}` } });
      if (response.status === 401 && canRefresh) {
        await refresh();
        response = await call(url, { method: "GET", headers: { authorization: `Bearer ${token}` } });
      }
      if (response.status === 404) return null;
      if (!response.ok) {
        throw new CrmError(codeFor(response.status), `Gmail answered HTTP ${response.status}.`, { provider: PROVIDER, status: response.status });
      }
      return messageToReply((await response.json()) as GmailMessage, id);
    },
  };
}

export function gmailConfigFromEnv(env: Env): GmailConfig {
  const value = (key: string) => env[key]?.trim() || undefined;
  return {
    accessToken: value("GMAIL_ACCESS_TOKEN"),
    clientId: value("GMAIL_CLIENT_ID"),
    clientSecret: value("GMAIL_CLIENT_SECRET"),
    refreshToken: value("GMAIL_REFRESH_TOKEN"),
    userId: value("GMAIL_USER_ID"),
  };
}
