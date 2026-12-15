// One error type for every data source behind the provider seam (the CRM and
// the optional enrichment API), and the one way tools turn an error into a
// result the model can act on. A raw error never reaches the model: its message
// could hold a URL, a response body or, from a careless library, a credential.

import { isCrmError } from "@gtm/crm";

export const DATA_ERROR_CODES = [
  "not_configured",
  "unauthorized",
  "rate_limited",
  "unavailable",
  "invalid",
  "unsupported",
  "not_found",
  "internal",
] as const;
export type DataErrorCode = (typeof DATA_ERROR_CODES)[number];
export type DataSource = "crm" | "enrichment" | "agent";

export class LeadDataError extends Error {
  readonly code: DataErrorCode;
  readonly source: DataSource;
  constructor(code: DataErrorCode, source: DataSource, message: string) {
    super(message);
    this.name = "LeadDataError";
    this.code = code;
    this.source = source;
  }
}

/** What a tool returns in place of data. Safe to show the model and the sales team. */
export interface ToolDataError {
  code: DataErrorCode;
  source: DataSource;
  /** True when trying again later may work (rate limit, outage). The agent itself never loops on it. */
  retryable: boolean;
  message: string;
  /** What the agent should do now, in one sentence. */
  whatToDo: string;
}

const RETRYABLE: ReadonlySet<DataErrorCode> = new Set(["rate_limited", "unavailable"]);

const WHAT_TO_DO: Record<DataErrorCode, string> = {
  not_configured: "Do not retry. Tell the team an administrator must finish the data-source setup.",
  unauthorized: "Do not retry. Tell the team the data-source credentials are missing, expired or lack a permission.",
  rate_limited: "Do not retry now. Tell the team the data source is rate-limited and the lead needs a later look.",
  unavailable: "Do not retry now. Tell the team the data source is down or slow and the lead needs a later look.",
  invalid: "Do not retry the same input. Report what was refused.",
  unsupported: "Do not retry. Report that the connected CRM cannot do this.",
  not_found: "Treat it as not found. Do not guess the missing data.",
  internal: "Do not retry. Report that the lookup failed for an internal reason.",
};

const LABEL: Record<DataSource, string> = { crm: "The CRM", enrichment: "The enrichment service", agent: "The agent" };

/** Strip anything that looks like a secret from a message we did not write ourselves. */
function scrub(message: string): string {
  return message
    .replace(/\b(bearer|token|key|secret|password)\b[\s:=]+\S+/gi, "$1 [hidden]")
    .replace(/\b(pat|sk|pk)-[A-Za-z0-9-_]{8,}/g, "[hidden]")
    .slice(0, 300);
}

/** Convert any thrown value into a LeadDataError for `source`. CrmError codes carry over. */
export function asLeadDataError(error: unknown, source: DataSource): LeadDataError {
  if (error instanceof LeadDataError) return error;
  if (isCrmError(error)) {
    // CrmError messages are already scrubbed by @gtm/crm; scrub again, cheaply, in case.
    return new LeadDataError(error.code, "crm", scrub(error.message));
  }
  // Unknown errors: do not pass the message on at all.
  return new LeadDataError("internal", source, "Unexpected error while loading lead data.");
}

export function toToolError(error: unknown, source: DataSource = "agent"): ToolDataError {
  const e = asLeadDataError(error, source);
  return {
    code: e.code,
    source: e.source,
    retryable: RETRYABLE.has(e.code),
    message: `${LABEL[e.source]}: ${e.message}`,
    whatToDo: WHAT_TO_DO[e.code],
  };
}
