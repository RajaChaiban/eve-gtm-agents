import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  emailDomain,
  employeeFit,
  evaluateRules,
  isBuyerTitle,
  isPersonalEmail,
  leadId,
  missingRequiredFields,
  validateDecision,
} from "../agent/lib/rules.ts";
import type { Company, Enrichment, LeadForm } from "../agent/lib/types.ts";

const form: LeadForm = {
  name: "Priya Raman",
  email: "priya.raman@tallgrass.example",
  company: "Tallgrass Software",
  jobTitle: "VP Engineering",
  message: "We want faster deploys.",
};

const icpCompany: Company = {
  name: "Tallgrass Software",
  domain: "tallgrass.example",
  employees: 420,
  industry: "Invoicing software",
  businessModel: "B2B",
  sellsSoftware: true,
  hasWebProduct: true,
  isHarborCustomer: false,
};

function enriched(company: Partial<Company> | null, title = "VP Engineering"): Enrichment {
  return {
    person: { name: "Test Person", title },
    company: company === null ? null : { ...icpCompany, ...company },
  };
}

describe("emailDomain", () => {
  it("returns the lower-cased domain", () => {
    assert.equal(emailDomain(" Priya@Tallgrass.Example "), "tallgrass.example");
  });
  it("returns null for text that is not an address", () => {
    for (const bad of ["", "priya", "priya@", "@tallgrass.example", "a b@c.example", "a@nodot"]) {
      assert.equal(emailDomain(bad), null, bad);
    }
  });
});

describe("isPersonalEmail", () => {
  it("flags free-mail domains", () => {
    assert.equal(isPersonalEmail("sam@freemail.example"), true);
    assert.equal(isPersonalEmail("SAM@GMAIL.COM"), true);
  });
  it("does not flag company domains or junk", () => {
    assert.equal(isPersonalEmail("priya@tallgrass.example"), false);
    assert.equal(isPersonalEmail("not an email"), false);
  });
});

describe("missingRequiredFields", () => {
  it("is empty for a complete form", () => {
    assert.deepEqual(missingRequiredFields(form), []);
  });
  it("lists blank and whitespace-only fields", () => {
    assert.deepEqual(missingRequiredFields({ ...form, company: "  ", message: "" }), [
      "company",
      "message",
    ]);
  });
  it("treats a malformed email as missing, once", () => {
    assert.deepEqual(missingRequiredFields({ ...form, email: "priya-at-tallgrass" }), ["email"]);
    assert.deepEqual(missingRequiredFields({ ...form, email: "" }), ["email"]);
  });
  it("does not require a job title", () => {
    assert.deepEqual(missingRequiredFields({ ...form, jobTitle: undefined }), []);
  });
});

describe("employeeFit", () => {
  it("includes both ends of the 50-2000 range", () => {
    assert.equal(employeeFit(49), "too_small");
    assert.equal(employeeFit(50), "in_range");
    assert.equal(employeeFit(2000), "in_range");
    assert.equal(employeeFit(2001), "too_large");
  });
  it("is unknown without a usable number", () => {
    assert.equal(employeeFit(null), "unknown");
    assert.equal(employeeFit(undefined), "unknown");
    assert.equal(employeeFit(Number.NaN), "unknown");
  });
});

describe("isBuyerTitle", () => {
  it("matches the four buyer roles and common spellings", () => {
    for (const title of [
      "CTO",
      "Chief Technology Officer",
      "VP Engineering",
      "V.P. of Engineering",
      "Vice President, Engineering",
      "Vice-President of Engineering",
      "SVP Engineering",
      "EVP, Engineering",
      "VP Eng",
      "Chief Technical Officer",
      "Head of Platform",
      "Senior Engineering Manager",
    ]) {
      assert.equal(isBuyerTitle(title), true, title);
    }
  });
  it("does not match other roles", () => {
    for (const title of ["Founder", "Account Executive", "Software Engineer", "Director", "", null]) {
      assert.equal(isBuyerTitle(title), false, String(title));
    }
  });
  it("does not match a buyer word used for another role", () => {
    for (const title of [
      "VP of Sales Engineering",
      "VP Sales, formerly engineering lead",
      "Assistant to the CTO",
      "Not a CTO",
      "Engineering Manager's assistant",
      "Former CTO",
      "VP Engagement",
    ]) {
      assert.equal(isBuyerTitle(title), false, title);
    }
  });
});

describe("leadId", () => {
  it("ignores case in the email and extra white space", () => {
    const spaced = { ...form, email: " Priya.Raman@TALLGRASS.example ", message: "We  want faster\ndeploys. " };
    assert.equal(leadId(spaced), leadId(form));
    assert.match(leadId(form), /^lead_[0-9a-f]{12}$/);
  });
  it("changes when any field changes", () => {
    const ids = new Set([
      leadId(form),
      leadId({ ...form, message: "" }),
      leadId({ ...form, message: "We want faster deploys and a quote." }),
      leadId({ ...form, email: "priya.raman@brightwell.example" }),
      leadId({ ...form, jobTitle: undefined }),
      leadId({ ...form, name: "", company: "Priya RamanTallgrass Software" }),
    ]);
    assert.equal(ids.size, 6);
  });
});

describe("evaluateRules", () => {
  it("allows QUALIFIED for an in-range B2B software company with a web product", () => {
    const report = evaluateRules(form, enriched({}));
    assert.deepEqual(report.qualifiedBlockers, []);
    assert.deepEqual(report.allowedCategories, ["QUALIFIED", "FOLLOW_UP", "NOT_SALES"]);
    assert.equal(report.buyerTitle, true);
    assert.equal(report.employeeFit, "in_range");
  });

  it("blocks QUALIFIED for a tiny agency and says why", () => {
    const report = evaluateRules(
      form,
      enriched({ employees: 6, businessModel: "AGENCY", sellsSoftware: false }, "Founder"),
    );
    assert.equal(report.allowedCategories.includes("QUALIFIED"), false);
    assert.equal(report.qualifiedBlockers.length, 2);
    assert.match(report.qualifiedBlockers[0]!, /too small \(6; target 50-2000\)/);
  });

  it("blocks QUALIFIED when the company is too large, unknown size, or has no web product", () => {
    assert.equal(evaluateRules(form, enriched({ employees: 14000 })).employeeFit, "too_large");
    for (const patch of [{ employees: 14000 }, { employees: null }, { hasWebProduct: false }]) {
      const report = evaluateRules(form, enriched(patch));
      assert.equal(report.allowedCategories.includes("QUALIFIED"), false, JSON.stringify(patch));
    }
  });

  it("blocks QUALIFIED for a personal email with no company match", () => {
    const report = evaluateRules({ ...form, email: "sam@freemail.example" }, enriched(null));
    assert.equal(report.personalEmail, true);
    assert.equal(report.companyFound, false);
    assert.equal(report.allowedCategories.includes("QUALIFIED"), false);
  });

  it("words an unknown head count once", () => {
    const report = evaluateRules(form, enriched({ employees: null }));
    assert.deepEqual(report.qualifiedBlockers, ["Employee count is unknown (target 50-2000)."]);
  });

  it("reports a field that is absent altogether as missing instead of throwing", () => {
    const partial = { name: "Priya Raman", email: "priya.raman@tallgrass.example" } as unknown as LeadForm;
    const report = evaluateRules(partial, enriched({}));
    assert.deepEqual(report.missingFields, ["company", "message"]);
    const empty = evaluateRules({} as unknown as LeadForm, enriched(null));
    assert.deepEqual(empty.missingFields, ["name", "email", "company", "message"]);
    assert.equal(empty.emailDomain, null);
  });

  it("blocks QUALIFIED when a required field is missing", () => {
    const report = evaluateRules({ ...form, message: "" }, enriched({}));
    assert.deepEqual(report.missingFields, ["message"]);
    assert.equal(report.allowedCategories.includes("QUALIFIED"), false);
  });

  it("allows SUPPORT when no company was found, because customer status is unknown", () => {
    const lead = { ...form, email: "mara@freemail.example", message: "Our Harbor deploys fail." };
    const report = evaluateRules(lead, enriched(null));
    assert.deepEqual(report.supportBlockers, []);
    assert.deepEqual(report.allowedCategories, ["FOLLOW_UP", "NOT_SALES", "SUPPORT"]);
  });

  it("blocks SUPPORT only for a known company that is not a customer", () => {
    assert.equal(evaluateRules(form, enriched({})).allowedCategories.includes("SUPPORT"), false);
    const customer = evaluateRules(form, enriched({ isHarborCustomer: true }));
    assert.equal(customer.existingCustomer, true);
    assert.deepEqual(customer.allowedCategories, ["QUALIFIED", "FOLLOW_UP", "NOT_SALES", "SUPPORT"]);
  });

  it("treats the buyer title as a signal, not a blocker", () => {
    const report = evaluateRules({ ...form, jobTitle: "Software Engineer" }, enriched({}));
    assert.equal(report.buyerTitle, false);
    assert.equal(report.allowedCategories.includes("QUALIFIED"), true);
  });

  it("uses the enriched title when the form has none", () => {
    const report = evaluateRules({ ...form, jobTitle: " " }, enriched({}, "Head of Platform"));
    assert.equal(report.buyerTitle, true);
  });
});

describe("validateDecision", () => {
  it("accepts an allowed category", () => {
    assert.deepEqual(validateDecision("QUALIFIED", evaluateRules(form, enriched({}))), { ok: true });
  });
  it("refuses QUALIFIED with the blockers in the message", () => {
    const check = validateDecision("QUALIFIED", evaluateRules(form, enriched({ employees: 6 })));
    assert.equal(check.ok, false);
    assert.match(check.ok ? "" : check.problem, /QUALIFIED is not allowed.*too small/);
  });
  it("refuses SUPPORT for a non-customer", () => {
    const check = validateDecision("SUPPORT", evaluateRules(form, enriched({})));
    assert.match(check.ok ? "" : check.problem, /not flagged as an existing Harbor customer/);
  });
  it("always accepts FOLLOW_UP and NOT_SALES", () => {
    const report = evaluateRules({ ...form, email: "x" }, enriched(null));
    assert.deepEqual(validateDecision("FOLLOW_UP", report), { ok: true });
    assert.deepEqual(validateDecision("NOT_SALES", report), { ok: true });
  });
});
