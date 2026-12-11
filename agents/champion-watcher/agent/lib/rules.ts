// Champion-watcher rules that a spreadsheet formula could check.
// Pure functions only: no I/O, no model, no eve imports. Tested in tests/rules.test.ts.
// The model never re-derives these; tools compute them and hand over the result.

import type {
  Action,
  Champion,
  ChangeKind,
  CompanyProfile,
  CompanyRef,
  Comparison,
  CrmAccount,
  Employment,
  Owner,
  RunMode,
} from "./types.ts";

/** Harbor's ideal customer profile. Change the numbers here, not in the prompt. */
export const ICP = {
  minEmployees: 50,
  maxEmployees: 2000,
  buyerTitles: ["CTO", "VP Engineering", "Head of Platform", "Engineering Manager"],
} as const;

/** Harbor's own domain. A champion who joins Harbor gets an alert, never outreach. */
export const HARBOR_DOMAIN = "harbor.example";

/** Old domain -> current domain, for companies that rebranded or were renamed. */
export type DomainAliases = Readonly<Record<string, string>>;

// ---------------------------------------------------------------------------
// Companies

/** "https://www.Acme.example:443/about", "acme.example." and "dana@acme.example" all become "acme.example". */
export function normalizeDomain(domain: string): string {
  return domain
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "")
    .replace(/[/?#].*$/, "")
    .replace(/^.*@/, "")
    .replace(/:\d*$/, "")
    .replace(/^www\./, "")
    .replace(/\.+$/, "");
}

/** Follow rebrand aliases to the domain a company uses today. */
export function canonicalDomain(domain: string, aliases: DomainAliases = {}): string {
  let current = normalizeDomain(domain);
  const seen = new Set<string>();
  while (Object.hasOwn(aliases, current) && !seen.has(current)) {
    seen.add(current);
    current = normalizeDomain(aliases[current]!);
  }
  return current;
}

/**
 * A rebrand is not a job change: two domains that alias to each other are one company.
 * Neither is a subdomain: "eu.acme.example" is part of "acme.example". An empty domain
 * matches nothing.
 */
export function sameCompany(a: string, b: string, aliases: DomainAliases = {}): boolean {
  const x = canonicalDomain(a, aliases);
  const y = canonicalDomain(b, aliases);
  if (x === "" || y === "") return false;
  return x === y || x.endsWith(`.${y}`) || y.endsWith(`.${x}`);
}

// ---------------------------------------------------------------------------
// Titles

/** null for a missing or blank title: the source does not know it. */
export function knownTitle(title: string | null | undefined): string | null {
  return typeof title === "string" && title.trim() !== "" ? title : null;
}

/** Spelling only: initialisms, punctuation, abbreviations. Keeps "of" so roles can still be read. */
function spellTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/\./g, "")
    .replace(/[,/\\|:;()\-–—]/g, " ")
    .replace(/&/g, " and ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\bsr\b/g, "senior")
    .replace(/\beng\b/g, "engineering")
    .replace(/\bdir\b/g, "director")
    .replace(/\bmgr\b/g, "manager")
    .replace(/\bsenior vice president\b/g, "svp")
    .replace(/\bexecutive vice president\b/g, "evp")
    .replace(/\bvice president\b/g, "vp")
    .replace(/\bexecutive vp\b/g, "evp")
    .replace(/\bchief technology officer\b/g, "cto");
}

function dropOf(title: string): string {
  return title.replace(/\bof\b/g, " ").replace(/\s+/g, " ").trim();
}

/** "Vice President of Engineering", "V.P., Eng." and "VP - Engineering" all become "vp engineering". */
export function canonicalTitle(title: string): string {
  return dropOf(spellTitle(title));
}

export function sameTitle(a: string, b: string): boolean {
  return canonicalTitle(a) === canonicalTitle(b);
}

// "Executive Assistant to the CTO", "Office of the CTO", "Chief of Staff": the executive
// named is the person served, not the holder's rung. Remove those phrases before ranking.
const SERVED_ROLE = /\b(to|of) (the )?(cto|ceo|cio|cpo|coo|cfo|chief \w+ officer|president|founders?|evp|svp|vp)\b/g;

function rankableTitle(title: string): string {
  return dropOf(spellTitle(title).replace(/\bchief of staff\b/g, " ").replace(SERVED_ROLE, " "));
}

const SENIORITY: readonly (readonly [RegExp, number])[] = [
  [/\b(chief|cto|ceo|cio|cpo|coo)\b/, 9],
  // EVP has no rung of its own between SVP and C-level; it ranks with SVP.
  [/\b(evp|svp)\b/, 8],
  [/\bvp\b/, 7],
  [/\bhead\b/, 6],
  [/\bsenior director\b/, 6],
  [/\bdirector\b/, 5],
  [/\bsenior (\w+ )?manager\b/, 4],
  [/\bmanager\b/, 3],
  [/\b(principal|staff|lead)\b/, 2],
  [/\bsenior\b/, 1],
];

/** A coarse 0-9 ladder. Only used to tell a promotion from another title change. */
export function seniorityRank(title: string): number {
  const rankable = rankableTitle(title);
  for (const [pattern, rank] of SENIORITY) if (pattern.test(rankable)) return rank;
  return 0;
}

const BUYER_TITLE_PATTERNS = [/\bcto\b/, /\bvp\b.*\bengineering\b/, /\bhead platform\b/, /\bengineering manager\b/];

/** Is this one of Harbor's usual buyer titles? A soft signal for the model. */
export function isBuyerTitle(title: string | null | undefined): boolean {
  const known = knownTitle(title);
  if (known === null) return false;
  const rankable = rankableTitle(known);
  return BUYER_TITLE_PATTERNS.some((pattern) => pattern.test(rankable));
}

// ---------------------------------------------------------------------------
// Comparing the record on file with the employment source

/** The YYYY-MM-DD day of an ISO date or date-time, or null when it is not a real date. */
export function isoDay(value: string): string | null {
  const match = /^(\d{4}-\d{2}-\d{2})(T[\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/.exec(value.trim());
  if (match === null) return null;
  const day = match[1]!;
  const parsed = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === day ? day : null;
}

/**
 * STALE_SOURCE: the source saw this state before the record on file was last
 * checked, or one of the dates cannot be read; it says nothing new.
 * NOT_FOUND: the employment source has no entry for this person.
 * LEFT_UNKNOWN: no current employer listed.
 * NO_COMPANY_DOMAIN: an employer is listed without a domain to compare.
 * MOVED: a different company. PROMOTED: same company, higher rung on the ladder.
 * TITLE_CHANGED: same company, a different title that is not higher.
 * UNCHANGED: nothing to report, including a missing or blank title.
 */
export function compareEmployment(
  champion: Champion,
  employment: Employment | null,
  aliases: DomainAliases = {},
): Comparison {
  if (employment === null) return "NOT_FOUND";
  const observed = isoDay(employment.observedAt);
  const checked = isoDay(champion.lastCheckedAt);
  if (observed === null || checked === null || observed < checked) return "STALE_SOURCE";
  if (employment.company === null) return "LEFT_UNKNOWN";
  if (normalizeDomain(employment.company.domain) === "" || normalizeDomain(champion.company.domain) === "") {
    return "NO_COMPANY_DOMAIN";
  }
  if (!sameCompany(champion.company.domain, employment.company.domain, aliases)) return "MOVED";
  const title = knownTitle(employment.title);
  if (title === null || sameTitle(champion.title, title)) return "UNCHANGED";
  return seniorityRank(title) > seniorityRank(champion.title) ? "PROMOTED" : "TITLE_CHANGED";
}

export function isReportable(comparison: Comparison): comparison is ChangeKind {
  return comparison === "MOVED" || comparison === "LEFT_UNKNOWN" || comparison === "PROMOTED";
}

// ---------------------------------------------------------------------------
// The new company: ideal-customer fit and CRM standing

export type IcpStatus = "FITS" | "DOES_NOT_FIT" | "UNKNOWN";

export interface IcpFit {
  status: IcpStatus;
  reasons: string[];
}

/**
 * DOES_NOT_FIT when any known fact breaks the profile. UNKNOWN when nothing
 * breaks it but the profile or the employee count is missing. FITS otherwise.
 */
export function icpFit(profile: CompanyProfile | null): IcpFit {
  if (profile === null) {
    return { status: "UNKNOWN", reasons: ["There is no company profile for this domain."] };
  }
  const failures: string[] = [];
  const unknowns: string[] = [];
  const { employees } = profile;
  if (employees === null || !Number.isFinite(employees)) {
    unknowns.push("Employee count is unknown.");
  } else if (employees < ICP.minEmployees) {
    failures.push(`${employees} employees is below the minimum of ${ICP.minEmployees}.`);
  } else if (employees > ICP.maxEmployees) {
    failures.push(`${employees} employees is above the maximum of ${ICP.maxEmployees}.`);
  }
  if (!(profile.businessModel === "B2B" && profile.sellsSoftware)) {
    failures.push("It is not a B2B software company.");
  }
  if (!profile.hasWebProduct) failures.push("It has no web product to deploy.");

  if (failures.length > 0) return { status: "DOES_NOT_FIT", reasons: failures };
  if (unknowns.length > 0) return { status: "UNKNOWN", reasons: unknowns };
  return {
    status: "FITS",
    reasons: [
      `B2B software company with a web product and ${employees} employees ` +
        `(target ${ICP.minEmployees}-${ICP.maxEmployees}).`,
    ],
  };
}

export type AccountStatus = "CUSTOMER" | "OPEN_OPPORTUNITY" | "NONE";

export interface AccountStanding {
  status: AccountStatus;
  owner: Owner | null;
  opportunityStage: string | null;
}

export function accountStanding(account: CrmAccount | null): AccountStanding {
  if (account === null) return { status: "NONE", owner: null, opportunityStage: null };
  return {
    status: account.status,
    owner: account.owner,
    opportunityStage: account.status === "OPEN_OPPORTUNITY" ? account.opportunityStage : null,
  };
}

// ---------------------------------------------------------------------------
// The change report handed to the model

export interface NewCompanyReport {
  profile: CompanyProfile | null;
  icp: IcpFit;
  account: AccountStanding;
  /** Soft signal: is the champion's new title one Harbor usually sells to? */
  buyerTitle: boolean;
}

export interface ChangeReport {
  championId: string;
  name: string;
  kind: ChangeKind;
  previous: { company: CompanyRef; title: string };
  current: { company: CompanyRef | null; title: string | null; workEmail: string | null };
  observedAt: string;
  /** Present only for MOVED. */
  newCompany: NewCompanyReport | null;
  relationshipNotes: string;
  accountOwner: Owner;
  /** Who the alert goes to. Set by code, not by the model. */
  alertRecipients: Owner[];
  /** Why OUTREACH is not allowed. Empty means it is allowed. */
  outreachBlockers: string[];
  allowedActions: Action[];
  /** Identifies this exact change, so it is alerted once. */
  changeKey: string;
}

export function isValidEmail(email: string | null | undefined): email is string {
  return typeof email === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

/**
 * One key per change. A move is keyed on the new company only, so a title the source
 * fills in or edits later is not a new move. A promotion is keyed on the new title.
 */
export function changeKey(
  championId: string,
  kind: ChangeKind,
  employment: Employment,
  aliases: DomainAliases = {},
): string {
  const domain = employment.company === null ? "-" : canonicalDomain(employment.company.domain, aliases);
  if (kind !== "PROMOTED") return [championId, kind, domain].join("|");
  const title = knownTitle(employment.title);
  return [championId, kind, domain, title === null ? "-" : canonicalTitle(title)].join("|");
}

export function outreachBlockers(
  kind: ChangeKind,
  employment: Employment,
  newCompany: NewCompanyReport | null,
  aliases: DomainAliases = {},
): string[] {
  if (kind !== "MOVED" || newCompany === null || employment.company === null) {
    return [`Outreach is drafted only for a move to a new company; this change is ${kind}.`];
  }
  const blockers: string[] = [];
  const company = employment.company.name;
  const domain = canonicalDomain(employment.company.domain, aliases);
  if (sameCompany(domain, HARBOR_DOMAIN, aliases)) {
    blockers.push(`${company} is Harbor itself; a colleague gets no outreach email.`);
  }
  if (newCompany.icp.status !== "FITS") {
    blockers.push(`${company} fit is ${newCompany.icp.status}: ${newCompany.icp.reasons.join(" ")}`);
  }
  if (newCompany.account.status === "CUSTOMER") {
    blockers.push(`${company} is already a Harbor customer; its account owner decides on contact.`);
  }
  if (newCompany.account.status === "OPEN_OPPORTUNITY") {
    const stage = newCompany.account.opportunityStage ?? "unknown";
    blockers.push(`${company} has an open opportunity (stage: ${stage}); its owner decides on contact.`);
  }
  if (!isValidEmail(employment.workEmail)) {
    blockers.push("No work email at the new company is on file.");
  } else if (!sameCompany(employment.workEmail, domain, aliases)) {
    const at = normalizeDomain(employment.workEmail);
    blockers.push(
      `The work email on file is at ${at}, not at ${company} (${domain}); the source may not have updated it.`,
    );
  }
  return blockers;
}

/** The owner on file, plus the owner of the new company's account when it has a different one. */
export function alertRecipients(accountOwner: Owner, newCompany: NewCompanyReport | null): Owner[] {
  const recipients = [accountOwner];
  const other = newCompany?.account.owner ?? null;
  if (other !== null && other.email.toLowerCase() !== accountOwner.email.toLowerCase()) {
    recipients.push(other);
  }
  return recipients;
}

/** Build the report for one reportable change. `newCompany` is the lookup result for a MOVED champion. */
export function buildChangeReport(
  champion: Champion,
  employment: Employment,
  kind: ChangeKind,
  lookup: { profile: CompanyProfile | null; account: CrmAccount | null } | null,
  aliases: DomainAliases = {},
): ChangeReport {
  const title = knownTitle(employment.title);
  const newCompany: NewCompanyReport | null =
    kind === "MOVED" && employment.company !== null
      ? {
          profile: lookup?.profile ?? null,
          icp: icpFit(lookup?.profile ?? null),
          account: accountStanding(lookup?.account ?? null),
          buyerTitle: isBuyerTitle(title),
        }
      : null;
  const blockers = outreachBlockers(kind, employment, newCompany, aliases);
  return {
    championId: champion.id,
    name: champion.name,
    kind,
    previous: { company: champion.company, title: champion.title },
    current: { company: employment.company, title, workEmail: employment.workEmail },
    observedAt: employment.observedAt,
    newCompany,
    relationshipNotes: champion.relationshipNotes,
    accountOwner: champion.accountOwner,
    alertRecipients: alertRecipients(champion.accountOwner, newCompany),
    outreachBlockers: blockers,
    allowedActions: blockers.length === 0 ? ["OUTREACH", "ALERT_ONLY"] : ["ALERT_ONLY"],
    changeKey: changeKey(champion.id, kind, employment, aliases),
  };
}

/** One line of facts, written by code, stored with every alert so the facts never depend on the model. */
export function factLine(report: ChangeReport): string {
  const before = `${report.previous.title} at ${report.previous.company.name}`;
  if (report.kind === "LEFT_UNKNOWN") {
    return `${report.name} left ${report.previous.company.name} (was ${report.previous.title}); new employer unknown.`;
  }
  if (report.kind === "PROMOTED") {
    return `${report.name} was promoted at ${report.previous.company.name}: ${report.previous.title} -> ${report.current.title}.`;
  }
  const after = `${report.current.title ?? "unknown title"} at ${report.current.company?.name ?? "unknown"}`;
  const fit = report.newCompany?.icp.status ?? "UNKNOWN";
  const account = report.newCompany?.account.status ?? "NONE";
  return `${report.name} moved: ${before} -> ${after}. Fit: ${fit}. Account: ${account}.`;
}

// ---------------------------------------------------------------------------
// Checking the model's answers

export type Check = { ok: true } | { ok: false; problem: string };

/** Does the model's chosen action survive the hard rules? */
export function validateAction(action: Action, report: ChangeReport): Check {
  if (report.allowedActions.includes(action)) return { ok: true };
  return {
    ok: false,
    problem: `${action} is not allowed for ${report.championId}. ${report.outreachBlockers.join(" ")}`,
  };
}

/** An outreach email may go only to the work email the employment source lists. */
export function validateEmailRecipient(to: string, report: ChangeReport): Check {
  const blocked = validateAction("OUTREACH", report);
  if (!blocked.ok) return blocked;
  const expected = report.current.workEmail!.trim().toLowerCase();
  if (to.trim().toLowerCase() === expected) return { ok: true };
  return { ok: false, problem: `The email must go to ${expected}, the address on file, not ${to}.` };
}

/**
 * Why post_alert and send_outreach_email refuse a call in a scheduled run, or null when the
 * run is interactive. Nobody can approve there, and per eve's schedules docs a tool that needs
 * approval fails the session instead of waiting, so the policy denies the call instead.
 */
export function scheduledRunRefusal(mode: RunMode): string | null {
  return mode === "scheduled" ? "Scheduled run: nobody can approve. Call queue_for_review instead." : null;
}

/** What happens after each action. A scheduled run has nobody to approve, so it queues drafts instead. */
export function nextStep(action: Action, mode: RunMode): string {
  if (mode === "scheduled") {
    return action === "OUTREACH"
      ? "Nobody can approve in a scheduled run. Load the outreach-email skill, write the alert and the " +
          "email draft, and call queue_for_review once with both. Do not call post_alert or send_outreach_email."
      : "Nobody can approve in a scheduled run. Write the alert and call queue_for_review once without an " +
          "email. Do not call post_alert.";
  }
  const queueInstead =
    " If the person asked you to queue instead of post, call queue_for_review once instead" +
    (action === "OUTREACH" ? ", with the alert and the email draft." : ".");
  return action === "OUTREACH"
    ? "Write the alert and call post_alert. Only after it returns as recorded, load the outreach-email " +
        "skill, draft the email, and call send_outreach_email. A person approves each one." +
        queueInstead
    : "Write the alert and call post_alert. A person approves it. Do not draft an email." + queueInstead;
}
