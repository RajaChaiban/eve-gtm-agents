// The seam between the agent and its data sources.
//
// Tools only ever call getReplyDataProvider(). Two parts, chosen separately:
// - replies (the mailbox): the fixture replies, or Gmail with
//   REPLY_TRIAGE_MAIL_PROVIDER=gmail (see gmail.ts).
// - leads: the fixture leads, or the CRM named by CRM_PROVIDER through @gtm/crm
//   (see crm.ts).
// With both unset this returns the fixture provider, exactly as before.

import { selectedProvider, CrmError, getCrmConnector } from "@gtm/crm";
import type { ConnectorDeps, CrmConnector, Env } from "@gtm/crm";
import { findCrmLead, parseStatusMap } from "./crm.ts";
import { fixtureProvider } from "./fixture-provider.ts";
import { gmailConfigFromEnv, gmailReplySource } from "./gmail.ts";
import type { Lead, Reply } from "./types.ts";

export interface ReplyDataProvider {
  /** One inbound reply by id, or null when the mail source has no such reply. */
  getReply(replyId: string): Promise<Reply | null>;
  /** The lead record for an email address, or null. Never throws for "not found". */
  getLeadByEmail(email: string): Promise<Lead | null>;
}

export const MAIL_PROVIDERS = ["fixture", "gmail"] as const;

/** REPLY_TRIAGE_MAIL_PROVIDER, lower case: "fixture" when unset. */
export function selectedMailProvider(env: Env = process.env): string {
  return (env.REPLY_TRIAGE_MAIL_PROVIDER ?? "").trim().toLowerCase() || "fixture";
}

/** Lead reads through a CRM connector. The connector is built on first use, so a config error surfaces as a tool result. */
export function crmLeadSource(connector: () => CrmConnector, env: Env): Pick<ReplyDataProvider, "getLeadByEmail"> {
  const { map } = parseStatusMap(env.REPLY_TRIAGE_CRM_STATUS_MAP);
  let cached: CrmConnector | null = null;
  return {
    async getLeadByEmail(email) {
      cached ??= connector();
      return findCrmLead(cached, email, map);
    },
  };
}

export function getReplyDataProvider(env: Env = process.env, deps: ConnectorDeps = {}): ReplyDataProvider {
  const crm = selectedProvider(env);
  const mail = selectedMailProvider(env);
  if (crm === "fixture" && mail === "fixture") return fixtureProvider;

  let getReply: ReplyDataProvider["getReply"];
  if (mail === "fixture") {
    getReply = fixtureProvider.getReply;
  } else if (mail === "gmail") {
    getReply = gmailReplySource({ ...gmailConfigFromEnv(env), fetch: deps.fetch }).getReply;
  } else {
    getReply = async () => {
      throw new CrmError("not_configured", `Unknown REPLY_TRIAGE_MAIL_PROVIDER "${mail.slice(0, 40)}".`, { provider: "gmail" });
    };
  }
  const leads = crm === "fixture" ? fixtureProvider : crmLeadSource(() => getCrmConnector(env, deps), env);
  return { getReply, getLeadByEmail: (email) => leads.getLeadByEmail(email) };
}
