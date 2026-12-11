import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { COMPANIES, PEOPLE, RESEARCH } from "../agent/lib/fixtures.ts";
import { getLeadDataProvider } from "../agent/lib/providers.ts";
import { evaluateRules, isPersonalEmail } from "../agent/lib/rules.ts";

const provider = getLeadDataProvider();

describe("fixture provider", () => {
  it("finds a known person and company, ignoring case", async () => {
    const result = await provider.enrichLead("Priya.Raman@Tallgrass.example");
    assert.equal(result.person?.title, "VP Engineering");
    assert.equal(result.company?.employees, 420);
  });

  it("finds the company for an unknown person at a known domain", async () => {
    const result = await provider.enrichLead("someone.new@tallgrass.example");
    assert.equal(result.person, null);
    assert.equal(result.company?.name, "Tallgrass Software");
  });

  it("returns nulls, not an error, for unknown or malformed emails", async () => {
    assert.deepEqual(await provider.enrichLead("sam@freemail.example"), { person: null, company: null });
    assert.deepEqual(await provider.enrichLead("not an email"), { person: null, company: null });
  });

  it("does not read inherited object properties as fixture rows", async () => {
    for (const key of ["constructor", "__proto__", "toString", "hasOwnProperty"]) {
      assert.deepEqual(await provider.enrichLead(key), { person: null, company: null }, key);
      assert.deepEqual(await provider.enrichLead(`a@${key}`), { person: null, company: null }, key);
      assert.equal(await provider.researchCompany(key), null, key);
    }
  });

  it("finds a known person at a free-mail domain without a company", async () => {
    const result = await provider.enrichLead("sam.okafor@freemail.example");
    assert.equal(result.person?.title, "Student");
    assert.equal(result.company, null);
  });

  it("accepts a domain or a URL for research", async () => {
    const byDomain = await provider.researchCompany("tallgrass.example");
    const byUrl = await provider.researchCompany("https://www.Tallgrass.example/about");
    assert.ok(byDomain);
    assert.deepEqual(byUrl, byDomain);
    assert.equal(await provider.researchCompany("nobody.example"), null);
  });

  it("accepts the other shapes a model may pass as a domain", async () => {
    const expected = await provider.researchCompany("tallgrass.example");
    for (const shape of [
      "tallgrass.example:443",
      "tallgrass.example.",
      "HTTPS://WWW.tallgrass.example?x=1",
      "https://tallgrass.example#pricing",
      "priya@tallgrass.example",
      "https://user:pw@www.tallgrass.example:8443/about?x=1",
    ]) {
      assert.deepEqual(await provider.researchCompany(shape), expected, shape);
    }
    assert.equal(await provider.researchCompany("  "), null);
  });
});

describe("fixture data", () => {
  it("uses only .example domains", () => {
    const domains = [
      ...Object.keys(COMPANIES),
      ...Object.values(COMPANIES).map((company) => company.domain),
      ...Object.keys(PEOPLE).map((email) => email.split("@")[1]!),
      ...Object.keys(RESEARCH),
    ];
    for (const domain of domains) assert.match(domain, /\.example$/);
  });

  it("keys each company by its own domain", () => {
    for (const [key, company] of Object.entries(COMPANIES)) assert.equal(company.domain, key);
  });

  it("gives every person a company row or a free-mail address", () => {
    for (const email of Object.keys(PEOPLE)) {
      const domain = email.split("@")[1]!;
      assert.ok(Object.hasOwn(COMPANIES, domain) || isPersonalEmail(email), email);
    }
  });

  it("gives one lead per rule outcome", async () => {
    const rules = async (email: string) => {
      const form = { name: "n", email, company: "c", message: "m" };
      return evaluateRules(form, await provider.enrichLead(email));
    };
    const blockers = async (email: string) => (await rules(email)).qualifiedBlockers.join(" ");

    // QUALIFIED allowed: mid-range, both ends of the range, and an existing customer.
    for (const email of [
      "priya.raman@tallgrass.example",
      "leo.brandt@signalforge.example",
      "ines.duarte@northgate.example",
      "mara.osei@brightwell.example",
    ]) {
      assert.deepEqual((await rules(email)).qualifiedBlockers, [], email);
    }
    assert.equal((await rules("leo.brandt@signalforge.example")).employeeFit, "in_range");
    assert.equal((await rules("ines.duarte@northgate.example")).employeeFit, "in_range");

    // QUALIFIED blocked, one reason each.
    assert.match(await blockers("jonas.eld@pixelpine.example"), /too small.*not a B2B software company/);
    assert.match(await blockers("tom.varga@meridianfreight.example"), /^Employee count is too large \(14000; target 50-2000\)\.$/);
    assert.match(await blockers("ada.lindqvist@driftwood.example"), /^Employee count is unknown \(target 50-2000\)\.$/);
    assert.match(await blockers("noor.haddad@pocketchef.example"), /^The company is not a B2B software company\.$/);
    assert.match(await blockers("felix.aumann@kestrelfirmware.example"), /^The company has no web product to deploy\.$/);
    assert.match(await blockers("dana.holt@lumenleads.example"), /too small.*not a B2B.*no web product/);
    assert.match(await blockers("sam.okafor@freemail.example"), /personal address.*no company/);

    // SUPPORT: allowed for a customer and for an unknown company, blocked for a known non-customer.
    assert.ok((await rules("mara.osei@brightwell.example")).allowedCategories.includes("SUPPORT"));
    assert.deepEqual((await rules("sam.okafor@freemail.example")).allowedCategories, [
      "FOLLOW_UP",
      "NOT_SALES",
      "SUPPORT",
    ]);
    assert.ok(!(await rules("priya.raman@tallgrass.example")).allowedCategories.includes("SUPPORT"));
  });

  it("has research for every company except the one that tests found: false", async () => {
    for (const domain of Object.keys(COMPANIES)) {
      const research = await provider.researchCompany(domain);
      if (domain === "lumenleads.example") assert.equal(research, null);
      else assert.equal(research?.domain, domain);
    }
  });
});
