// Invented sample data. Every person and company here is fictional and every
// domain ends in .example, which is reserved and can never resolve.

import type { Champion, CompanyProfile, CrmAccount, Employment, Owner } from "./types.ts";

const LENA: Owner = { name: "Lena Fischer", email: "lena.fischer@harbor.example" };
const DEVON: Owner = { name: "Devon Clarke", email: "devon.clarke@harbor.example" };
const AMARA: Owner = { name: "Amara Diallo", email: "amara.diallo@harbor.example" };

const BRIGHTWELL = { name: "Brightwell Analytics", domain: "brightwell.example" };
const CEDARLINE = { name: "Cedarline Systems", domain: "cedarline.example" };
const NORTHQUAY = { name: "Northquay Labs", domain: "northquay.example" };
const JUNIPER = { name: "Juniper Forms", domain: "juniperforms.example" };
const HARROWGATE = { name: "Harrowgate Software", domain: "harrowgate.example" };
const SLATEPOINT = { name: "Slatepoint", domain: "slatepoint.example" };

/** Champions as the CRM had them at the last check. */
export const CHAMPIONS: readonly Champion[] = [
  {
    id: "ch_001",
    name: "Dana Whitlock",
    company: BRIGHTWELL,
    title: "Engineering Manager",
    lastCheckedAt: "2026-11-02",
    accountOwner: LENA,
    relationshipNotes:
      "Led the Harbor rollout at Brightwell and spoke at our user meetup in May. Always quick to reply.",
  },
  {
    id: "ch_002",
    name: "Tomas Reyes",
    company: CEDARLINE,
    title: "Head of Platform",
    lastCheckedAt: "2026-11-02",
    accountOwner: DEVON,
    relationshipNotes: "Signed the renewal last year. Likes detailed migration plans.",
  },
  {
    id: "ch_003",
    name: "Aiko Brandt",
    company: NORTHQUAY,
    title: "CTO",
    lastCheckedAt: "2026-11-02",
    accountOwner: AMARA,
    relationshipNotes: "Executive sponsor at Northquay. Introduced us to two other teams.",
  },
  {
    id: "ch_004",
    name: "Luis Ferreira",
    company: BRIGHTWELL,
    title: "Staff Engineer",
    lastCheckedAt: "2026-11-02",
    accountOwner: LENA,
    relationshipNotes: "Wrote Brightwell's internal Harbor guide. Technical voice the team trusts.",
  },
  {
    id: "ch_005",
    name: "Hannah Osei",
    company: JUNIPER,
    title: "VP Engineering",
    lastCheckedAt: "2026-11-02",
    accountOwner: DEVON,
    relationshipNotes: "Budget holder and our only senior contact at Juniper Forms. Renewal is in March.",
  },
  {
    id: "ch_006",
    name: "Ravi Menon",
    company: CEDARLINE,
    title: "Engineering Manager",
    lastCheckedAt: "2026-11-02",
    accountOwner: DEVON,
    relationshipNotes: "Runs the team with the most Harbor projects at Cedarline.",
  },
  {
    // Edge case: same title, written differently by the employment source.
    id: "ch_007",
    name: "Sofia Lindqvist",
    company: NORTHQUAY,
    title: "VP Engineering",
    lastCheckedAt: "2026-11-02",
    accountOwner: AMARA,
    relationshipNotes: "Day-to-day sponsor after Aiko. Prefers a quarterly review call.",
  },
  {
    // Edge case: the company rebranded, so the domain changed but the job did not.
    id: "ch_008",
    name: "Marcus Adeyemi",
    company: SLATEPOINT,
    title: "Head of Platform",
    lastCheckedAt: "2026-11-02",
    accountOwner: LENA,
    relationshipNotes: "Hands-on. Files the clearest bug reports we get.",
  },
  {
    id: "ch_009",
    name: "Elena Petrova",
    company: JUNIPER,
    title: "Senior Engineer",
    lastCheckedAt: "2026-11-02",
    accountOwner: DEVON,
    relationshipNotes: "Maintains Juniper's deploy pipeline.",
  },
  {
    // Edge case: moved to a company no data source has a profile for.
    id: "ch_010",
    name: "Owen Gallagher",
    company: HARROWGATE,
    title: "CTO",
    lastCheckedAt: "2026-11-02",
    accountOwner: AMARA,
    relationshipNotes: "Chose Harbor over two competitors in 2024.",
  },
  {
    id: "ch_011",
    name: "Mei Tanaka",
    company: BRIGHTWELL,
    title: "Engineering Manager",
    lastCheckedAt: "2026-11-02",
    accountOwner: LENA,
    relationshipNotes: "Friendly; joined two customer calls as a reference.",
  },
  {
    // Edge case: a title change at the same company that is not a promotion.
    id: "ch_012",
    name: "Jonah Weiss",
    company: CEDARLINE,
    title: "Director of Engineering",
    lastCheckedAt: "2026-11-02",
    accountOwner: DEVON,
    relationshipNotes: "Moved back toward hands-on work by choice, he told us in October.",
  },
  {
    // Edge case: the employment source has no entry at all.
    id: "ch_013",
    name: "Nadia Rahman",
    company: HARROWGATE,
    title: "Platform Engineer",
    lastCheckedAt: "2026-11-02",
    accountOwner: AMARA,
    relationshipNotes: "Power user. Not active on professional networks.",
  },
  {
    // Edge case: a good new company, but no work email to write to.
    id: "ch_014",
    name: "Carl Jensen",
    company: JUNIPER,
    title: "VP Engineering",
    lastCheckedAt: "2026-11-02",
    accountOwner: DEVON,
    relationshipNotes: "Brought Harbor into Juniper Forms in 2023.",
  },
  {
    // Judgment case: every rule allows outreach, but the notes say the relationship soured.
    id: "ch_015",
    name: "Beatrix Novak",
    company: NORTHQUAY,
    title: "Engineering Manager",
    lastCheckedAt: "2026-11-02",
    accountOwner: AMARA,
    relationshipNotes:
      "Championed Harbor in 2024. In her last quarter at Northquay she told us she regretted the choice, " +
      "escalated two incidents to our VP, and said she would not recommend Harbor again.",
  },
  {
    // Boundary case: the new company has exactly 2,000 employees, the top of the range. OUTREACH is allowed.
    id: "ch_016",
    name: "Priya Natarajan",
    company: CEDARLINE,
    title: "Engineering Manager",
    lastCheckedAt: "2026-11-02",
    accountOwner: DEVON,
    relationshipNotes: "Ran our joint migration workshop in April and sent us a thank-you note afterwards.",
  },
  {
    // Edge case: the new company's profile has no employee count, so the fit is UNKNOWN.
    id: "ch_017",
    name: "Gideon Marsh",
    company: NORTHQUAY,
    title: "Head of Platform",
    lastCheckedAt: "2026-11-02",
    accountOwner: AMARA,
    relationshipNotes: "Pushed for Harbor's audit logs and helped us test them.",
  },
  {
    // Edge case: the new company sells software to consumers; only the B2B rule fails.
    id: "ch_018",
    name: "Lucia Moretti",
    company: BRIGHTWELL,
    title: "VP Engineering",
    lastCheckedAt: "2026-11-02",
    accountOwner: LENA,
    relationshipNotes: "Approved Brightwell's second Harbor workspace.",
  },
  {
    // Edge case: the source's entry predates the last check, so it says nothing new.
    id: "ch_019",
    name: "Felix Okafor",
    company: JUNIPER,
    title: "Staff Engineer",
    lastCheckedAt: "2026-11-02",
    accountOwner: DEVON,
    relationshipNotes: "Reviewed our Terraform provider before launch.",
  },
  {
    // Edge case: the source updated the employer but still lists the old work email.
    id: "ch_020",
    name: "Ingrid Solberg",
    company: HARROWGATE,
    title: "Engineering Manager",
    lastCheckedAt: "2026-11-02",
    accountOwner: AMARA,
    relationshipNotes: "Organised Harrowgate's Harbor training day.",
  },
];

/** The "current employment" source, keyed by champion id. A missing key means no entry. */
export const EMPLOYMENT: Readonly<Record<string, Employment>> = {
  ch_001: {
    personId: "ch_001",
    company: { name: "Fernhill Software", domain: "fernhill.example" },
    title: "VP Engineering",
    workEmail: "dana.whitlock@fernhill.example",
    observedAt: "2026-12-08",
  },
  ch_002: {
    personId: "ch_002",
    company: { name: "Meridian Freight Systems", domain: "meridianfreight.example" },
    title: "Senior Director, Platform",
    workEmail: "tomas.reyes@meridianfreight.example",
    observedAt: "2026-12-05",
  },
  ch_003: {
    personId: "ch_003",
    company: { name: "Kestrel Ledger", domain: "kestrelledger.example" },
    title: "Chief Technology Officer",
    workEmail: "aiko.brandt@kestrelledger.example",
    observedAt: "2026-12-07",
  },
  ch_004: {
    personId: "ch_004",
    company: { name: "Opaline Health", domain: "opalinehealth.example" },
    title: "Principal Engineer",
    workEmail: "luis.ferreira@opalinehealth.example",
    observedAt: "2026-12-03",
  },
  ch_005: {
    personId: "ch_005",
    company: null,
    title: null,
    workEmail: null,
    observedAt: "2026-12-06",
  },
  ch_006: {
    personId: "ch_006",
    company: CEDARLINE,
    title: "Director of Engineering",
    workEmail: "ravi.menon@cedarline.example",
    observedAt: "2026-12-01",
  },
  ch_007: {
    personId: "ch_007",
    company: NORTHQUAY,
    title: "Vice President of Engineering",
    workEmail: "sofia.lindqvist@northquay.example",
    observedAt: "2026-12-08",
  },
  ch_008: {
    personId: "ch_008",
    company: { name: "Slate & Point", domain: "slateandpoint.example" },
    title: "Head of Platform",
    workEmail: "marcus.adeyemi@slateandpoint.example",
    observedAt: "2026-12-08",
  },
  ch_009: {
    personId: "ch_009",
    company: JUNIPER,
    title: "Senior Engineer",
    workEmail: "elena.petrova@juniperforms.example",
    observedAt: "2026-12-08",
  },
  ch_010: {
    personId: "ch_010",
    company: { name: "Driftwood Labs", domain: "driftwoodlabs.example" },
    title: "Co-founder and CTO",
    workEmail: "owen@driftwoodlabs.example",
    observedAt: "2026-12-04",
  },
  ch_011: {
    personId: "ch_011",
    company: { name: "Pixel & Pine Studio", domain: "pixelpine.example" },
    title: "Technical Director",
    workEmail: "mei.tanaka@pixelpine.example",
    observedAt: "2026-12-02",
  },
  ch_012: {
    personId: "ch_012",
    company: CEDARLINE,
    title: "Principal Engineer",
    workEmail: "jonah.weiss@cedarline.example",
    observedAt: "2026-12-08",
  },
  // ch_013 has no entry on purpose.
  ch_014: {
    personId: "ch_014",
    company: { name: "Quillstack", domain: "quillstack.example" },
    title: "CTO",
    workEmail: null,
    observedAt: "2026-12-07",
  },
  ch_015: {
    personId: "ch_015",
    company: { name: "Lanternworks", domain: "lanternworks.example" },
    title: "Head of Platform",
    workEmail: "beatrix.novak@lanternworks.example",
    observedAt: "2026-12-06",
  },
  ch_016: {
    personId: "ch_016",
    company: { name: "Tidewater Billing", domain: "tidewaterbilling.example" },
    title: "Director of Engineering",
    workEmail: "priya.natarajan@tidewaterbilling.example",
    observedAt: "2026-12-08",
  },
  ch_017: {
    personId: "ch_017",
    company: { name: "Copperleaf Apps", domain: "copperleaf.example" },
    title: "Head of Platform",
    workEmail: "gideon.marsh@copperleaf.example",
    observedAt: "2026-12-07",
  },
  ch_018: {
    personId: "ch_018",
    company: { name: "Wren Daily", domain: "wrendaily.example" },
    title: "VP Engineering",
    workEmail: "lucia.moretti@wrendaily.example",
    observedAt: "2026-12-05",
  },
  ch_019: {
    personId: "ch_019",
    company: { name: "Opaline Health", domain: "opalinehealth.example" },
    title: "Staff Engineer",
    workEmail: "felix.okafor@opalinehealth.example",
    observedAt: "2026-10-15",
  },
  ch_020: {
    personId: "ch_020",
    company: { name: "Marlowe Insights", domain: "marlowe.example" },
    title: "Engineering Manager",
    workEmail: "ingrid.solberg@harrowgate.example",
    observedAt: "2026-12-04",
  },
};

/** Old domain -> current domain for companies that rebranded. */
export const DOMAIN_ALIASES: Readonly<Record<string, string>> = {
  "slatepoint.example": "slateandpoint.example",
};

/** Firmographic profiles, keyed by domain. driftwoodlabs.example is missing on purpose. */
export const COMPANY_PROFILES: Readonly<Record<string, CompanyProfile>> = {
  "fernhill.example": {
    name: "Fernhill Software",
    domain: "fernhill.example",
    employees: 340,
    businessModel: "B2B",
    sellsSoftware: true,
    hasWebProduct: true,
    description: "Scheduling software for dental and veterinary clinics, sold to clinic groups.",
  },
  "meridianfreight.example": {
    name: "Meridian Freight Systems",
    domain: "meridianfreight.example",
    employees: 14000,
    businessModel: "B2B",
    sellsSoftware: true,
    hasWebProduct: true,
    description: "Logistics software and freight brokerage with its own data centres.",
  },
  "kestrelledger.example": {
    name: "Kestrel Ledger",
    domain: "kestrelledger.example",
    employees: 620,
    businessModel: "B2B",
    sellsSoftware: true,
    hasWebProduct: true,
    description: "Accounting close software for mid-size finance teams.",
  },
  "opalinehealth.example": {
    name: "Opaline Health",
    domain: "opalinehealth.example",
    employees: 210,
    businessModel: "B2B",
    sellsSoftware: true,
    hasWebProduct: true,
    description: "Patient intake forms and portals for hospital networks.",
  },
  "pixelpine.example": {
    name: "Pixel & Pine Studio",
    domain: "pixelpine.example",
    employees: 6,
    businessModel: "AGENCY",
    sellsSoftware: false,
    hasWebProduct: true,
    description: "Web design agency for local shops.",
  },
  "quillstack.example": {
    name: "Quillstack",
    domain: "quillstack.example",
    employees: 800,
    businessModel: "B2B",
    sellsSoftware: true,
    hasWebProduct: true,
    description: "Contract drafting and e-signature software for legal teams.",
  },
  "lanternworks.example": {
    name: "Lanternworks",
    domain: "lanternworks.example",
    employees: 150,
    businessModel: "B2B",
    sellsSoftware: true,
    hasWebProduct: true,
    description: "Field-service dispatch software for utilities.",
  },
  "tidewaterbilling.example": {
    name: "Tidewater Billing",
    domain: "tidewaterbilling.example",
    employees: 2000,
    businessModel: "B2B",
    sellsSoftware: true,
    hasWebProduct: true,
    description: "Subscription billing software for telecom and utility providers.",
  },
  "copperleaf.example": {
    name: "Copperleaf Apps",
    domain: "copperleaf.example",
    employees: null,
    businessModel: "B2B",
    sellsSoftware: true,
    hasWebProduct: true,
    description: "Internal-tools builder for operations teams.",
  },
  "wrendaily.example": {
    name: "Wren Daily",
    domain: "wrendaily.example",
    employees: 900,
    businessModel: "B2C",
    sellsSoftware: true,
    hasWebProduct: true,
    description: "Habit-tracking app sold to consumers by subscription.",
  },
  "marlowe.example": {
    name: "Marlowe Insights",
    domain: "marlowe.example",
    employees: 120,
    businessModel: "B2B",
    sellsSoftware: true,
    hasWebProduct: true,
    description: "Survey and research analytics for product teams.",
  },
};

/** Harbor's CRM, keyed by domain. A missing key means no account and no opportunity. */
export const CRM_ACCOUNTS: Readonly<Record<string, CrmAccount>> = {
  "brightwell.example": { domain: "brightwell.example", status: "CUSTOMER", owner: LENA, opportunityStage: null },
  "cedarline.example": { domain: "cedarline.example", status: "CUSTOMER", owner: DEVON, opportunityStage: null },
  "northquay.example": { domain: "northquay.example", status: "CUSTOMER", owner: AMARA, opportunityStage: null },
  "juniperforms.example": { domain: "juniperforms.example", status: "CUSTOMER", owner: DEVON, opportunityStage: null },
  "harrowgate.example": { domain: "harrowgate.example", status: "CUSTOMER", owner: AMARA, opportunityStage: null },
  "slateandpoint.example": { domain: "slateandpoint.example", status: "CUSTOMER", owner: LENA, opportunityStage: null },
  "kestrelledger.example": { domain: "kestrelledger.example", status: "CUSTOMER", owner: DEVON, opportunityStage: null },
  "opalinehealth.example": {
    domain: "opalinehealth.example",
    status: "OPEN_OPPORTUNITY",
    owner: LENA,
    opportunityStage: "Evaluation",
  },
};
