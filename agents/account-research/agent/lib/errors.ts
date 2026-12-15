// What a tool tells the model when a data source or the CRM fails. The model
// never sees a raw error: a raw message can carry CRM response text or (from a
// careless library) a credential. Each code maps to a fixed message and a fixed
// next step. Only "not_configured" passes its message through, because the
// shared connector builds it from variable NAMES alone (see packages/crm).
//
// Plain TypeScript: no eve imports. Tested in tests/crm-provider.test.ts.

import { isCrmError } from "@gtm/crm";

export const RESEARCH_ERROR_CODES = ["duplicate_accounts", "no_crm_record"] as const;
export type ResearchErrorCode = (typeof RESEARCH_ERROR_CODES)[number];

/** An error raised by this agent's own provider code. Its message is written here and is safe to show. */
export class ResearchError extends Error {
  readonly code: ResearchErrorCode;
  constructor(code: ResearchErrorCode, message: string) {
    super(message);
    this.name = "ResearchError";
    this.code = code;
  }
}

export interface ToolError {
  /** A CrmError code, a ResearchError code, "outcome_unknown" (writes only), or "unexpected". */
  code: string;
  /** What went wrong, in words the rep can be told. Never a raw error message. */
  message: string;
  /** What the model should do next. */
  whatToDo: string;
}

const STOP = "Stop and tell the rep. Do not write a brief from memory or from another source.";

const READ_ERRORS: Record<string, Omit<ToolError, "code">> = {
  unauthorized: {
    message: "The CRM refused the agent's credentials, or they lack a permission this read needs.",
    whatToDo: `${STOP} An admin must fix the CRM connection; retrying will not help.`,
  },
  rate_limited: {
    message: "The CRM is limiting how many requests the agent may make right now.",
    whatToDo: `${STOP} The rep can ask again in a few minutes.`,
  },
  unavailable: {
    message: "The CRM did not answer in time or returned a server error.",
    whatToDo: `${STOP} The rep can ask again later.`,
  },
  not_found: {
    message: "The CRM has no such record.",
    whatToDo: "Call find_account again with what the rep typed. Do not guess another account.",
  },
  invalid: {
    message: "The CRM rejected the request as invalid.",
    whatToDo: `${STOP}`,
  },
  unsupported: {
    message: "The connected CRM cannot do this.",
    whatToDo: `${STOP}`,
  },
};

const WRITE_ERRORS: Record<string, Omit<ToolError, "code">> = {
  ...READ_ERRORS,
  unauthorized: {
    message: "The CRM refused to save the note: the credentials are wrong or lack write permission.",
    whatToDo: "Nothing was saved. Tell the rep an admin must fix the CRM connection. Do not call save_crm_note again.",
  },
  rate_limited: {
    message: "The CRM refused to save the note because of its rate limit. It did not save it.",
    whatToDo: "Nothing was saved. Tell the rep; they can ask you to save it again later, which needs a new approval.",
  },
  invalid: {
    message: "The CRM rejected the note as invalid. Nothing was saved.",
    whatToDo: "Tell the rep the note was not saved. Do not call save_crm_note again.",
  },
  not_found: {
    message: "The CRM no longer has this account record. Nothing was saved.",
    whatToDo: "Tell the rep the account may have been merged or deleted. Do not call save_crm_note again.",
  },
};

/** The CRM did not confirm a write: it may or may not have saved the note. */
export const OUTCOME_UNKNOWN: ToolError = {
  code: "outcome_unknown",
  message: "The CRM did not confirm the save. The note may or may not be in the CRM.",
  whatToDo:
    "Do not call save_crm_note again: a second call could save the note twice. Tell the rep to check the " +
    "account's notes in the CRM.",
};

/** Map any thrown value to what a tool returns. `write` is for save_crm_note's CRM call. */
export function toToolError(error: unknown, operation: "read" | "write" = "read"): ToolError {
  if (isCrmError(error)) {
    if (error.code === "not_configured") {
      return {
        code: error.code,
        message: `The CRM connection is not set up: ${error.message}`,
        whatToDo: `${STOP} An admin must set the listed environment variables.`,
      };
    }
    if (operation === "write" && error.code === "unavailable") return OUTCOME_UNKNOWN;
    const table = operation === "write" ? WRITE_ERRORS : READ_ERRORS;
    const known = table[error.code];
    if (known) return { code: error.code, ...known };
  }
  if (error instanceof ResearchError) {
    return { code: error.code, message: error.message, whatToDo: `${STOP}` };
  }
  return {
    code: operation === "write" ? OUTCOME_UNKNOWN.code : "unexpected",
    message:
      operation === "write" ? OUTCOME_UNKNOWN.message : "Reading the account's sources failed with an unexpected error.",
    whatToDo: operation === "write" ? OUTCOME_UNKNOWN.whatToDo : STOP,
  };
}
