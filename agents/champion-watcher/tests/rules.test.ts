import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  accountStanding,
  alertRecipients,
  buildChangeReport,
  canonicalDomain,
  canonicalTitle,
  changeKey,
  compareEmployment,
  factLine,
  icpFit,
  isBuyerTitle,
  isReportable,
  isValidEmail,
  nextStep,
  normalizeDomain,
  outreachBlockers,
  sameCompany,
  sameTitle,
  seniorityRank,
  validateAction,
  validateEmailRecipient,
} from "../agent/lib/rules.ts";
import type { Champion, CompanyProfile, CrmAccount, Employment, Owner } from "../agent/lib/types.ts";

const lena: Owner = { name: "Lena Fischer", email: "lena.fischer@harbor.example" };
const devon: Owner = { name: "Devon Clarke", email: "devon.clarke@harbor.example" };

const champion: Champion = {
  id: "ch_t",
  name: "Dana Whitlock",
  company: { name: "Brightwell Analytics", domain: "brightwell.example" },
  title: "Engineering Manager",
  lastCheckedAt: "2026-11-02",
  accountOwner: lena,
  relationshipNotes: "Led the rollout.",
};

function employed(overrides: Partial<Employment> = {}): Employment {
  return {
    personId: "ch_t",
    company: { name: "Fernhill Software", domain: "fernhill.example" },
    title: "VP Engineering",
    workEmail: "dana.whitlock@fernhill.example",
    observedAt: "2026-12-08",
    ...overrides,
  };
}

const icpProfile: CompanyProfile = {
  name: "Fernhill Software",
  domain: "fernhill.example",
  employees: 340,
  businessModel: "B2B",
  sellsSoftware: true,
  hasWebProduct: true,
  description: "Scheduling software for clinics.",
};

function account(status: CrmAccount["status"], owner: Owner = devon): CrmAccount {
  return {
    domain: "fernhill.example",
    status,
    owner,
    opportunityStage: status === "OPEN_OPPORTUNITY" ? "Evaluation" : null,
  };
}

const aliases = { "slatepoint.example": "slateandpoint.example" };

describe("normalizeDomain / canonicalDomain / sameCompany", () => {
  it("strips scheme, www, path and case", () => {
    assert.equal(normalizeDomain(" https://WWW.Fernhill.Example/about "), "fernhill.example");
  });
  it("follows a rebrand alias", () => {
    assert.equal(canonicalDomain("Slatepoint.example", aliases), "slateandpoint.example");
    assert.equal(canonicalDomain("fernhill.example", aliases), "fernhill.example");
  });
  it("follows chained aliases and survives a cycle", () => {
    assert.equal(canonicalDomain("a.example", { "a.example": "b.example", "b.example": "c.example" }), "c.example");
    const looped = canonicalDomain("a.example", { "a.example": "b.example", "b.example": "a.example" });
    assert.ok(["a.example", "b.example"].includes(looped));
  });
  it("treats a rebranded domain as the same company", () => {
    assert.equal(sameCompany("slatepoint.example", "slateandpoint.example", aliases), true);
    assert.equal(sameCompany("slatepoint.example", "slateandpoint.example"), false);
    assert.equal(sameCompany("brightwell.example", "fernhill.example", aliases), false);
  });
});

describe("canonicalTitle / sameTitle", () => {
  it("makes spelling variants equal", () => {
    assert.equal(canonicalTitle("Vice President of Engineering"), "vp engineering");
    assert.equal(canonicalTitle("VP, Engineering"), "vp engineering");
    assert.equal(canonicalTitle("Chief Technology Officer"), "cto");
    assert.equal(canonicalTitle("Sr. Engineering Manager"), "senior engineering manager");
    assert.equal(sameTitle("VP Engineering", "Vice President of Engineering"), true);
    assert.equal(sameTitle("Head of Platform", "head  of platform"), true);
  });
  it("keeps different jobs different", () => {
    assert.equal(sameTitle("Engineering Manager", "Director of Engineering"), false);
    assert.equal(sameTitle("VP Engineering", "SVP Engineering"), false);
  });
});

describe("seniorityRank", () => {
  it("orders the ladder", () => {
    const ladder = [
      "Platform Engineer",
      "Senior Engineer",
      "Staff Engineer",
      "Engineering Manager",
      "Senior Engineering Manager",
      "Director of Engineering",
      "Head of Platform",
      "VP Engineering",
      "Senior Vice President, Engineering",
      "Chief Technology Officer",
    ];
    const ranks = ladder.map(seniorityRank);
    for (let i = 1; i < ranks.length; i += 1) {
      assert.ok(ranks[i]! > ranks[i - 1]!, `${ladder[i]} > ${ladder[i - 1]}`);
    }
  });
  it("ranks a senior director above a director and a co-founder CTO at the top", () => {
    assert.ok(seniorityRank("Senior Director, Platform") > seniorityRank("Director of Platform"));
    assert.equal(seniorityRank("Co-founder and CTO"), 9);
  });
});

describe("isBuyerTitle", () => {
  it("recognizes Harbor's buyer titles in their variants", () => {
    const titles = [
      "CTO",
      "Chief Technology Officer",
      "VP Engineering",
      "Vice President of Engineering",
      "Head of Platform",
      "Engineering Manager",
    ];
    for (const title of titles) assert.equal(isBuyerTitle(title), true, title);
  });
  it("rejects other titles and empty input", () => {
    for (const title of ["Staff Engineer", "VP Marketing", "Technical Director", "", null, undefined]) {
      assert.equal(isBuyerTitle(title), false, String(title));
    }
  });
});

describe("compareEmployment", () => {
  const sameCompanyAs = (title: string | null) => employed({ company: champion.company, title });

  it("NOT_FOUND when the source has no entry", () => {
    assert.equal(compareEmployment(champion, null), "NOT_FOUND");
  });
  it("LEFT_UNKNOWN when no current employer is listed", () => {
    const left = employed({ company: null, title: null, workEmail: null });
    assert.equal(compareEmployment(champion, left), "LEFT_UNKNOWN");
  });
  it("MOVED when the company differs, even with the same title", () => {
    assert.equal(compareEmployment(champion, employed()), "MOVED");
    assert.equal(compareEmployment(champion, employed({ title: "Engineering Manager" })), "MOVED");
  });
  it("PROMOTED for a higher title at the same company", () => {
    assert.equal(compareEmployment(champion, sameCompanyAs("Director of Engineering")), "PROMOTED");
  });
  it("TITLE_CHANGED for a lower or level title at the same company", () => {
    assert.equal(compareEmployment(champion, sameCompanyAs("Principal Engineer")), "TITLE_CHANGED");
    assert.equal(compareEmployment(champion, sameCompanyAs("Platform Engineering Manager")), "TITLE_CHANGED");
  });
  it("UNCHANGED for the same title written differently, or a missing title", () => {
    const vp = { ...champion, title: "VP Engineering" };
    assert.equal(compareEmployment(vp, sameCompanyAs("Vice President of Engineering")), "UNCHANGED");
    assert.equal(compareEmployment(champion, sameCompanyAs(null)), "UNCHANGED");
  });
  it("UNCHANGED when only the domain changed through a rebrand", () => {
    const atSlatepoint = { ...champion, company: { name: "Slatepoint", domain: "slatepoint.example" } };
    const now = employed({
      company: { name: "Slate & Point", domain: "slateandpoint.example" },
      title: "Engineering Manager",
    });
    assert.equal(compareEmployment(atSlatepoint, now, aliases), "UNCHANGED");
    assert.equal(compareEmployment(atSlatepoint, now), "MOVED");
  });
});

describe("isReportable", () => {
  it("is true for the three reported kinds only", () => {
    const all = [
      "MOVED",
      "LEFT_UNKNOWN",
      "PROMOTED",
      "TITLE_CHANGED",
      "UNCHANGED",
      "NOT_FOUND",
      "STALE_SOURCE",
      "NO_COMPANY_DOMAIN",
    ] as const;
    assert.deepEqual(all.map(isReportable), [true, true, true, false, false, false, false, false]);
  });
});

describe("icpFit", () => {
  it("FITS inside the range, including both edges", () => {
    for (const employees of [50, 340, 2000]) {
      assert.equal(icpFit({ ...icpProfile, employees }).status, "FITS", String(employees));
    }
  });
  it("DOES_NOT_FIT just outside the range", () => {
    assert.equal(icpFit({ ...icpProfile, employees: 49 }).status, "DOES_NOT_FIT");
    assert.equal(icpFit({ ...icpProfile, employees: 2001 }).status, "DOES_NOT_FIT");
  });
  it("DOES_NOT_FIT for a non-B2B, non-software or no-web-product company", () => {
    assert.equal(icpFit({ ...icpProfile, businessModel: "B2C" }).status, "DOES_NOT_FIT");
    assert.equal(icpFit({ ...icpProfile, sellsSoftware: false }).status, "DOES_NOT_FIT");
    assert.equal(icpFit({ ...icpProfile, hasWebProduct: false }).status, "DOES_NOT_FIT");
  });
  it("lists every failure", () => {
    const fit = icpFit({
      ...icpProfile,
      employees: 6,
      businessModel: "AGENCY",
      sellsSoftware: false,
      hasWebProduct: false,
    });
    assert.equal(fit.reasons.length, 3);
  });
  it("UNKNOWN without a profile or an employee count", () => {
    assert.equal(icpFit(null).status, "UNKNOWN");
    assert.equal(icpFit({ ...icpProfile, employees: null }).status, "UNKNOWN");
  });
  it("a known failure wins over an unknown employee count", () => {
    assert.equal(icpFit({ ...icpProfile, employees: null, hasWebProduct: false }).status, "DOES_NOT_FIT");
  });
});

describe("accountStanding", () => {
  it("NONE without a CRM record", () => {
    assert.deepEqual(accountStanding(null), { status: "NONE", owner: null, opportunityStage: null });
  });
  it("carries the owner, and the stage only for an open opportunity", () => {
    assert.deepEqual(accountStanding(account("OPEN_OPPORTUNITY")), {
      status: "OPEN_OPPORTUNITY",
      owner: devon,
      opportunityStage: "Evaluation",
    });
    assert.deepEqual(accountStanding({ ...account("CUSTOMER"), opportunityStage: "stale" }), {
      status: "CUSTOMER",
      owner: devon,
      opportunityStage: null,
    });
  });
});

describe("isValidEmail", () => {
  it("accepts an address and rejects the rest", () => {
    assert.equal(isValidEmail("dana@fernhill.example"), true);
    for (const bad of ["", "dana", "dana@", "@fernhill.example", "a b@c.example", "a@nodot", null, undefined]) {
      assert.equal(isValidEmail(bad), false, String(bad));
    }
  });
});

describe("changeKey", () => {
  it("is stable across spelling variants of the same change", () => {
    const a = changeKey("ch_t", "MOVED", employed({ title: "VP Engineering" }));
    const b = changeKey(
      "ch_t",
      "MOVED",
      employed({
        title: "Vice President of Engineering",
        company: { name: "Fernhill", domain: "WWW.fernhill.example" },
      }),
    );
    assert.equal(a, b);
    assert.equal(a, "ch_t|MOVED|fernhill.example");
  });
  it("differs for a different company or champion", () => {
    const base = changeKey("ch_t", "MOVED", employed());
    const elsewhere = employed({ company: { name: "Other", domain: "other.example" } });
    assert.notEqual(base, changeKey("ch_t", "MOVED", elsewhere));
    assert.notEqual(base, changeKey("ch_u", "MOVED", employed()));
  });
  it("handles a departure with no company or title", () => {
    const left = employed({ company: null, title: null });
    assert.equal(changeKey("ch_t", "LEFT_UNKNOWN", left), "ch_t|LEFT_UNKNOWN|-");
  });
});

describe("buildChangeReport / outreachBlockers", () => {
  const moved = (profile: CompanyProfile | null, crm: CrmAccount | null, employment = employed()) =>
    buildChangeReport(champion, employment, "MOVED", { profile, account: crm });

  it("allows OUTREACH for a move to a fitting company with no account and a work email", () => {
    const report = moved(icpProfile, null);
    assert.deepEqual(report.outreachBlockers, []);
    assert.deepEqual(report.allowedActions, ["OUTREACH", "ALERT_ONLY"]);
    assert.equal(report.newCompany?.icp.status, "FITS");
    assert.equal(report.newCompany?.account.status, "NONE");
    assert.equal(report.newCompany?.buyerTitle, true);
    assert.deepEqual(report.previous, { company: champion.company, title: "Engineering Manager" });
    assert.equal(report.current.workEmail, "dana.whitlock@fernhill.example");
  });
  it("blocks OUTREACH when the company does not fit or the fit is unknown", () => {
    assert.deepEqual(moved({ ...icpProfile, employees: 14000 }, null).allowedActions, ["ALERT_ONLY"]);
    const unknown = moved(null, null);
    assert.deepEqual(unknown.allowedActions, ["ALERT_ONLY"]);
    assert.match(unknown.outreachBlockers[0]!, /UNKNOWN/);
  });
  it("blocks OUTREACH for an existing customer or an open opportunity", () => {
    const customer = moved(icpProfile, account("CUSTOMER"));
    assert.match(customer.outreachBlockers.join(" "), /already a Harbor customer/);
    const opportunity = moved(icpProfile, account("OPEN_OPPORTUNITY"));
    assert.match(opportunity.outreachBlockers.join(" "), /open opportunity \(stage: Evaluation\)/);
  });
  it("blocks OUTREACH without a usable work email", () => {
    for (const workEmail of [null, "not-an-address"]) {
      const report = moved(icpProfile, null, employed({ workEmail }));
      assert.match(report.outreachBlockers.join(" "), /No work email/);
    }
  });
  it("reports every blocker at once", () => {
    const report = moved({ ...icpProfile, employees: 6 }, account("CUSTOMER"), employed({ workEmail: null }));
    assert.equal(report.outreachBlockers.length, 3);
  });
  it("never allows OUTREACH for a departure or a promotion, and sets no new company", () => {
    const left = employed({ company: null, title: null, workEmail: null });
    const leftReport = buildChangeReport(champion, left, "LEFT_UNKNOWN", null);
    assert.deepEqual(leftReport.allowedActions, ["ALERT_ONLY"]);
    assert.equal(leftReport.newCompany, null);
    const promoted = employed({ company: champion.company, title: "Director of Engineering" });
    const promotedReport = buildChangeReport(champion, promoted, "PROMOTED", null);
    assert.deepEqual(promotedReport.allowedActions, ["ALERT_ONLY"]);
    assert.equal(promotedReport.newCompany, null);
    assert.equal(outreachBlockers("PROMOTED", promoted, null).length, 1);
  });
});

describe("alertRecipients", () => {
  const withOwner = (owner: Owner | null) =>
    buildChangeReport(champion, employed(), "MOVED", {
      profile: icpProfile,
      account: owner ? account("CUSTOMER", owner) : null,
    }).newCompany;

  it("is the owner on file when the new company has no account", () => {
    assert.deepEqual(alertRecipients(lena, withOwner(null)), [lena]);
    assert.deepEqual(alertRecipients(lena, null), [lena]);
  });
  it("adds the new account's owner when it is someone else", () => {
    assert.deepEqual(alertRecipients(lena, withOwner(devon)), [lena, devon]);
  });
  it("does not list the same owner twice", () => {
    const sameOwner = withOwner({ ...lena, email: "Lena.Fischer@Harbor.example" });
    assert.deepEqual(alertRecipients(lena, sameOwner), [lena]);
  });
});

describe("factLine", () => {
  it("describes each kind from the data", () => {
    const moved = buildChangeReport(champion, employed(), "MOVED", { profile: icpProfile, account: null });
    assert.equal(
      factLine(moved),
      "Dana Whitlock moved: Engineering Manager at Brightwell Analytics -> " +
        "VP Engineering at Fernhill Software. Fit: FITS. Account: NONE.",
    );
    const gone = employed({ company: null, title: null, workEmail: null });
    const left = buildChangeReport(champion, gone, "LEFT_UNKNOWN", null);
    assert.match(factLine(left), /left Brightwell Analytics .* new employer unknown/);
    const up = employed({ company: champion.company, title: "Director of Engineering" });
    const promoted = buildChangeReport(champion, up, "PROMOTED", null);
    assert.match(factLine(promoted), /promoted at Brightwell Analytics: Engineering Manager -> Director of Engineering/);
  });
});

describe("validateAction / validateEmailRecipient", () => {
  const open = buildChangeReport(champion, employed(), "MOVED", { profile: icpProfile, account: null });
  const blocked = buildChangeReport(champion, employed(), "MOVED", {
    profile: icpProfile,
    account: account("CUSTOMER"),
  });

  it("accepts an allowed action", () => {
    assert.deepEqual(validateAction("OUTREACH", open), { ok: true });
    assert.deepEqual(validateAction("ALERT_ONLY", open), { ok: true });
    assert.deepEqual(validateAction("ALERT_ONLY", blocked), { ok: true });
  });
  it("refuses OUTREACH when it is blocked, with the reason", () => {
    const check = validateAction("OUTREACH", blocked);
    assert.equal(check.ok, false);
    assert.match(check.ok ? "" : check.problem, /already a Harbor customer/);
  });
  it("accepts only the work email on file, ignoring case and spaces", () => {
    assert.deepEqual(validateEmailRecipient(" Dana.Whitlock@Fernhill.example ", open), { ok: true });
    const wrong = validateEmailRecipient("dana.whitlock@brightwell.example", open);
    assert.equal(wrong.ok, false);
    assert.match(wrong.ok ? "" : wrong.problem, /dana\.whitlock@fernhill\.example/);
  });
  it("refuses any recipient when OUTREACH is blocked", () => {
    assert.equal(validateEmailRecipient("dana.whitlock@fernhill.example", blocked).ok, false);
  });
});

describe("nextStep", () => {
  it("sends an interactive run to the approval tools", () => {
    assert.match(nextStep("OUTREACH", "interactive"), /post_alert.*send_outreach_email/s);
    assert.match(nextStep("ALERT_ONLY", "interactive"), /post_alert/);
    assert.match(nextStep("ALERT_ONLY", "interactive"), /Do not draft an email/);
  });
  it("sends a scheduled run to the review queue only", () => {
    for (const action of ["OUTREACH", "ALERT_ONLY"] as const) {
      assert.match(nextStep(action, "scheduled"), /call queue_for_review/);
      assert.match(nextStep(action, "scheduled"), /Do not call post_alert/);
    }
  });
});
