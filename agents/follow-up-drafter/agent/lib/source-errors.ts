// Turns a failure from the data source (the CRM, or anything else behind the
// ThreadProvider) into a short result the model can act on. The raw error never
// reaches the model: only a fixed message per CrmError code, plus the names (never
// the values) of missing environment variables for `not_configured`.

import { isCrmError } from "@gtm/crm";

export interface SourceFailure {
  /** The CrmError code, or "unexpected" for anything else. */
  code: string;
  /** True when trying again later may work. */
  retryable: boolean;
  message: string;
}

const MESSAGES: Record<string, { retryable: boolean; message: string }> = {
  unavailable: {
    retryable: true,
    message: "The CRM did not answer (network error, timeout or server error) after several tries.",
  },
  rate_limited: {
    retryable: true,
    message: "The CRM refused the request for volume (rate limit). Try again in a few minutes.",
  },
  unauthorized: {
    retryable: false,
    message: "The CRM refused the credentials or they lack a permission. An administrator must fix the CRM connection.",
  },
  invalid: { retryable: false, message: "The CRM rejected the request as invalid." },
  not_found: { retryable: false, message: "The CRM has no such record." },
  unsupported: { retryable: false, message: "The CRM cannot do this through its API." },
};

export function describeSourceFailure(error: unknown): SourceFailure {
  if (isCrmError(error)) {
    if (error.code === "not_configured") {
      // The connector's own message lists variable names only, never values.
      return { code: error.code, retryable: false, message: `The CRM connection is not set up. ${error.message}` };
    }
    const known = MESSAGES[error.code] ?? { retryable: false, message: "The CRM returned an error." };
    return { code: error.code, ...known };
  }
  return { code: "unexpected", retryable: false, message: "The lead record could not be read because of an unexpected error." };
}

/** The next step for the model after a failed read. Nothing may be drafted from a record that was not read. */
export function sourceFailureNextStep(failure: SourceFailure): string {
  return failure.retryable
    ? "Do not draft or send anything. Tell the user the CRM could not be read right now and to try again later. Do not call the tool again in this turn."
    : "Do not draft or send anything. Tell the user the lead record could not be read and pass on the message. Do not call the tool again.";
}
