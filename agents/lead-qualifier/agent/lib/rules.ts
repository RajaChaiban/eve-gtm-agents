// Qualification rules that a spreadsheet formula could check.
// Pure functions only: no I/O, no model, no eve imports. Tested in tests/rules.test.ts.
// The model never re-derives these; tools compute them and hand over the result.

import { createHash } from "node:crypto";
import type { Category, Enrichment, LeadForm } from "./types.ts";

/** Harbor's target company size. The prompt holds no numbers: change them here only. */
export const ICP = {
  minEmployees: 50,
  maxEmployees: 2000,
} as const;

// Free-mail domains. "freemail.example" and "inbox.example" are the invented
// ones used by this repo's fixtures. The rest are real providers on purpose:
// this is a lookup list for the rule, not sample data.
const PERSONAL_EMAIL_DOMAINS = new Set([
  "freemail.example",
  "inbox.example",
  "gmail.com",
  "googlemail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "yahoo.com",
  "icloud.com",
  "proton.me",
  "protonmail.com",
  "aol.com",
]);

// Harbor's buyers: CTO, VP Engineering, Head of Platform, Engineering Manager.
// Matched against a lower-cased title with dots removed and commas and hyphens
// turned into spaces. To add a buyer role, add a pattern here and a test.
const BUYER_TITLE_PATTERNS = [
  /\bcto\b/,
  /\bchief (technology|technical) officer\b/,
  // The role must come straight after the rank, so "VP of Sales Engineering" does not match.
  /\b([se]?vp|vice president) (of )?eng(ineering)?\b/,
  /\bhead of platform\b/,
  /\bengineering manager\b/,
];

// Words that mean the title names a buyer without being one ("Assistant to the CTO").
const NOT_THE_BUYER = /\b(assistant|aide|secretary|not|former|formerly)\b/;

const REQUIRED_FIELDS = ["name", "email", "company", "message"] as const;

export type EmployeeFit = "in_range" | "too_small" | "too_large" | "unknown";

export interface RuleReport {
  missingFields: string[];
  emailDomain: string | null;
  personalEmail: boolean;
  companyFound: boolean;
  existingCustomer: boolean;
  employeeFit: EmployeeFit;
  b2bSoftware: boolean;
  hasWebProduct: boolean;
  /** A hint from pattern matching on the title. It blocks nothing and the model may overrule it. */
  buyerTitle: boolean;
  /** Why QUALIFIED is not allowed. Empty means it is allowed. */
  qualifiedBlockers: string[];
  /** Why SUPPORT is not allowed. Empty means it is allowed. */
  supportBlockers: string[];
  allowedCategories: Category[];
}

/** A form field as trimmed text. A caller outside the Zod schema may leave a field out. */
function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** Lower-cased domain of an email address, or null if it is not a usable address. */
export function emailDomain(email: string): string | null {
  const match = /^[^\s@]+@([^\s@]+\.[^\s@]+)$/.exec(text(email).toLowerCase());
  return match ? match[1]! : null;
}

export function isPersonalEmail(email: string): boolean {
  const domain = emailDomain(email);
  return domain !== null && PERSONAL_EMAIL_DOMAINS.has(domain);
}

export function missingRequiredFields(form: LeadForm): string[] {
  const missing: string[] = REQUIRED_FIELDS.filter((field) => text(form[field]) === "");
  if (!missing.includes("email") && emailDomain(form.email) === null) missing.push("email");
  return missing;
}

/**
 * A short fingerprint of the form. enrich_lead returns it and the later tools
 * ask for it back together with the form, so a form that changed between calls
 * is refused. Case in the email and runs of white space do not change it.
 */
export function leadId(form: LeadForm): string {
  const fields = [form.name, text(form.email).toLowerCase(), form.company, form.jobTitle, form.message];
  const normalized = fields.map((field) => text(field).replace(/\s+/g, " "));
  return `lead_${createHash("sha256").update(JSON.stringify(normalized)).digest("hex").slice(0, 12)}`;
}

export function employeeFit(employees: number | null | undefined): EmployeeFit {
  if (employees === null || employees === undefined || !Number.isFinite(employees)) return "unknown";
  if (employees < ICP.minEmployees) return "too_small";
  if (employees > ICP.maxEmployees) return "too_large";
  return "in_range";
}

export function isBuyerTitle(title: string | null | undefined): boolean {
  if (!title) return false;
  const normalized = title
    .toLowerCase()
    .replace(/\./g, "")
    .replace(/[,\-‐-―]/g, " ")
    .replace(/\s+/g, " ");
  if (NOT_THE_BUYER.test(normalized)) return false;
  return BUYER_TITLE_PATTERNS.some((pattern) => pattern.test(normalized));
}

/** Run every rule for one lead. The form's job title wins over the enriched one. */
export function evaluateRules(form: LeadForm, enrichment: Enrichment): RuleReport {
  const company = enrichment.company;
  const missingFields = missingRequiredFields(form);
  const personalEmail = isPersonalEmail(form.email);
  const fit = employeeFit(company?.employees);
  const b2bSoftware = company !== null && company.businessModel === "B2B" && company.sellsSoftware === true;
  const hasWebProduct = company?.hasWebProduct === true;
  // Unknown is not "no": say which, so the team knows what to check.
  const b2bUnknown =
    company !== null &&
    !b2bSoftware &&
    (company.businessModel === "UNKNOWN" || company.sellsSoftware === null) &&
    company.businessModel !== "B2C" &&
    company.businessModel !== "AGENCY" &&
    company.sellsSoftware !== false;
  const existingCustomer = company?.isHarborCustomer ?? false;

  const qualifiedBlockers: string[] = [];
  if (missingFields.length > 0) {
    qualifiedBlockers.push(`Missing required fields: ${missingFields.join(", ")}.`);
  }
  if (personalEmail) qualifiedBlockers.push("The email is a personal address, not a company one.");
  if (company === null) {
    qualifiedBlockers.push("Enrichment found no company for this email domain.");
  } else {
    if (fit !== "in_range") {
      const target = `target ${ICP.minEmployees}-${ICP.maxEmployees}`;
      qualifiedBlockers.push(
        fit === "unknown"
          ? `Employee count is unknown (${target}).`
          : `Employee count is ${fit.replace("_", " ")} (${company.employees}; ${target}).`,
      );
    }
    if (!b2bSoftware) {
      qualifiedBlockers.push(
        b2bUnknown
          ? "Whether the company sells B2B software is unknown."
          : "The company is not a B2B software company.",
      );
    }
    if (!hasWebProduct) {
      qualifiedBlockers.push(
        company.hasWebProduct === null
          ? "Whether the company has a web product is unknown."
          : "The company has no web product to deploy.",
      );
    }
  }

  // Only a known company that is not a customer blocks SUPPORT. When enrichment
  // found no company (a customer writing from a personal address, a domain the
  // data source missed), customer status is unknown and the model reads the message.
  const supportBlockers =
    company !== null && !existingCustomer
      ? ["The company is not flagged as an existing Harbor customer."]
      : [];

  const allowedCategories: Category[] = ["FOLLOW_UP", "NOT_SALES"];
  if (qualifiedBlockers.length === 0) allowedCategories.unshift("QUALIFIED");
  if (supportBlockers.length === 0) allowedCategories.push("SUPPORT");

  return {
    missingFields,
    emailDomain: emailDomain(form.email),
    personalEmail,
    companyFound: company !== null,
    existingCustomer,
    employeeFit: fit,
    b2bSoftware,
    hasWebProduct,
    buyerTitle: isBuyerTitle(text(form.jobTitle) || enrichment.person?.title),
    qualifiedBlockers,
    supportBlockers,
    allowedCategories,
  };
}

/**
 * The rule report when the lead data could not be loaded (CRM or enrichment
 * down, not configured). It fails closed: without the facts nobody can tell a
 * new lead from an existing customer, so only FOLLOW_UP is allowed and a
 * person looks at the lead. `problem` is a short, credential-free sentence.
 */
export function dataUnavailableReport(form: LeadForm, problem: string): RuleReport {
  const blocker = `Lead data could not be loaded, so the rules could not run: ${problem}`;
  return {
    missingFields: missingRequiredFields(form),
    emailDomain: emailDomain(form.email),
    personalEmail: isPersonalEmail(form.email),
    companyFound: false,
    existingCustomer: false,
    employeeFit: "unknown",
    b2bSoftware: false,
    hasWebProduct: false,
    buyerTitle: isBuyerTitle(text(form.jobTitle)),
    qualifiedBlockers: [blocker],
    supportBlockers: [blocker],
    allowedCategories: ["FOLLOW_UP"],
  };
}

export type DecisionCheck = { ok: true } | { ok: false; problem: string };

/** Does the model's chosen category survive the hard rules? */
export function validateDecision(category: Category, report: RuleReport): DecisionCheck {
  if (report.allowedCategories.includes(category)) return { ok: true };
  // SUPPORT, and NOT_SALES when the data is unavailable, are refused for the support blockers.
  const blockers = category === "QUALIFIED" ? report.qualifiedBlockers : report.supportBlockers;
  return { ok: false, problem: `${category} is not allowed for this lead. ${blockers.join(" ")}` };
}

/** What happens after each category. Only QUALIFIED leads get an email; send_email enforces that. */
export const NEXT_STEP: Record<Category, string> = {
  QUALIFIED:
    "Load the reply-email skill, draft the reply, and call send_email once. A person approves it before it goes out.",
  FOLLOW_UP:
    "Do not send email. Tell the sales team what is missing or what to check before a rep replies.",
  SUPPORT: "Do not send email. Tell the team to pass this to Harbor support, with the customer's problem.",
  NOT_SALES: "Do not send email. Say briefly why this is not a sales lead.",
};

/** Added to nextStep when a real CRM is connected (enrich_lead says crm.connected: true). */
export const CRM_LOG_STEP =
  "Then call log_to_crm once with the same leadId, form, reasons and category; a person approves the note.";
