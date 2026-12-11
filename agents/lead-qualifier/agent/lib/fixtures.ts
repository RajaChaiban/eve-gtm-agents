// Invented sample data. Every person and company here is fictional and every
// domain ends in .example, which is reserved and can never resolve.
//
// Each company is here for a rule outcome; tests/providers.test.ts asserts them.
//   tallgrass        fits every rule (mid-range)
//   signalforge      fits every rule at the lower size limit; its form message is a pitch
//   northgate        fits every rule at the upper size limit
//   brightwell       fits every rule and is an existing customer
//   pixelpine        too small, an agency
//   meridianfreight  too large
//   driftwood        size unknown
//   pocketchef       software, but sold to consumers
//   kestrelfirmware  B2B software with no web product
//   lumenleads       fails three rules and has no research notes (found: false)

import type { Company, Person, Research } from "./types.ts";

export const COMPANIES: Record<string, Company> = {
  "tallgrass.example": {
    name: "Tallgrass Software",
    domain: "tallgrass.example",
    employees: 420,
    industry: "Invoicing software for wholesalers",
    businessModel: "B2B",
    sellsSoftware: true,
    hasWebProduct: true,
    isHarborCustomer: false,
  },
  "pixelpine.example": {
    name: "Pixel & Pine Studio",
    domain: "pixelpine.example",
    employees: 6,
    industry: "Web design agency",
    businessModel: "AGENCY",
    sellsSoftware: false,
    hasWebProduct: true,
    isHarborCustomer: false,
  },
  "brightwell.example": {
    name: "Brightwell Analytics",
    domain: "brightwell.example",
    employees: 310,
    industry: "Retail analytics software",
    businessModel: "B2B",
    sellsSoftware: true,
    hasWebProduct: true,
    isHarborCustomer: true,
  },
  "meridianfreight.example": {
    name: "Meridian Freight Systems",
    domain: "meridianfreight.example",
    employees: 14000,
    industry: "Logistics software",
    businessModel: "B2B",
    sellsSoftware: true,
    hasWebProduct: true,
    isHarborCustomer: false,
  },
  "lumenleads.example": {
    name: "Lumen Leads",
    domain: "lumenleads.example",
    employees: 25,
    industry: "Lead-list reseller",
    businessModel: "B2B",
    sellsSoftware: false,
    hasWebProduct: false,
    isHarborCustomer: false,
  },
  "signalforge.example": {
    name: "Signalforge",
    domain: "signalforge.example",
    employees: 50,
    industry: "Sales outreach software",
    businessModel: "B2B",
    sellsSoftware: true,
    hasWebProduct: true,
    isHarborCustomer: false,
  },
  "northgate.example": {
    name: "Northgate Health Systems",
    domain: "northgate.example",
    employees: 2000,
    industry: "Scheduling software for clinics",
    businessModel: "B2B",
    sellsSoftware: true,
    hasWebProduct: true,
    isHarborCustomer: false,
  },
  "driftwood.example": {
    name: "Driftwood Labs",
    domain: "driftwood.example",
    employees: null,
    industry: "Developer tools",
    businessModel: "B2B",
    sellsSoftware: true,
    hasWebProduct: true,
    isHarborCustomer: false,
  },
  "pocketchef.example": {
    name: "PocketChef",
    domain: "pocketchef.example",
    employees: 140,
    industry: "Recipe app for home cooks",
    businessModel: "B2C",
    sellsSoftware: true,
    hasWebProduct: true,
    isHarborCustomer: false,
  },
  "kestrelfirmware.example": {
    name: "Kestrel Firmware",
    domain: "kestrelfirmware.example",
    employees: 300,
    industry: "Firmware for industrial sensors",
    businessModel: "B2B",
    sellsSoftware: true,
    hasWebProduct: false,
    isHarborCustomer: false,
  },
};

export const PEOPLE: Record<string, Person> = {
  "priya.raman@tallgrass.example": { name: "Priya Raman", title: "VP Engineering" },
  "jonas.eld@pixelpine.example": { name: "Jonas Eld", title: "Founder" },
  "mara.osei@brightwell.example": { name: "Mara Osei", title: "Engineering Manager" },
  "tom.varga@meridianfreight.example": { name: "Tom Varga", title: "Head of Platform" },
  "dana.holt@lumenleads.example": { name: "Dana Holt", title: "Account Executive" },
  "leo.brandt@signalforge.example": { name: "Leo Brandt", title: "Partnerships Manager" },
  "ines.duarte@northgate.example": { name: "Ines Duarte", title: "CTO" },
  "ada.lindqvist@driftwood.example": { name: "Ada Lindqvist", title: "Engineering Manager" },
  "noor.haddad@pocketchef.example": { name: "Noor Haddad", title: "VP Engineering" },
  "felix.aumann@kestrelfirmware.example": { name: "Felix Aumann", title: "Head of Platform" },
  // A known person with a free-mail address: enrichment finds the person and no company.
  "sam.okafor@freemail.example": { name: "Sam Okafor", title: "Student" },
};

export const RESEARCH: Record<string, Research> = {
  "tallgrass.example": {
    domain: "tallgrass.example",
    summary:
      "Tallgrass Software sells a web app that wholesalers use to send and track invoices. " +
      "The product is a single-page web app with a public API.",
    recentNews: [
      "Announced a second product, a customer payments portal, planned for next quarter.",
      "Engineering blog post describes deploys that take 40 minutes and block the team on Fridays.",
    ],
    techSignals: ["React front end", "Node.js API", "Self-managed virtual machines"],
    hiringSignals: ["Hiring two platform engineers", "Hiring a site reliability engineer"],
  },
  "pixelpine.example": {
    domain: "pixelpine.example",
    summary: "Pixel & Pine Studio is a six-person agency that builds marketing sites for local shops.",
    recentNews: ["Launched a new site for a bakery chain."],
    techSignals: ["Static sites", "A hosted site builder for most clients"],
    hiringSignals: [],
  },
  "brightwell.example": {
    domain: "brightwell.example",
    summary:
      "Brightwell Analytics sells dashboards to retailers. It has hosted its web app on Harbor for two years.",
    recentNews: ["Opened a second office."],
    techSignals: ["Next.js front end", "Deployed on Harbor"],
    hiringSignals: ["Hiring a data engineer"],
  },
  "meridianfreight.example": {
    domain: "meridianfreight.example",
    summary:
      "Meridian Freight Systems is a 14,000-person logistics company with a large in-house platform team.",
    recentNews: ["Signed a five-year contract with a cloud provider."],
    techSignals: ["Private data centres", "In-house deployment tooling"],
    hiringSignals: ["Hiring across many teams"],
  },
  "signalforge.example": {
    domain: "signalforge.example",
    summary:
      "Signalforge sells a web app that sales teams use to send email sequences to prospect lists.",
    recentNews: ["Launched a partner programme for software vendors."],
    techSignals: ["Ruby on Rails app", "Hosted on a cloud provider's virtual machines"],
    hiringSignals: ["Hiring three sales representatives"],
  },
  "northgate.example": {
    domain: "northgate.example",
    summary: "Northgate Health Systems sells a web app that clinics use to schedule staff and rooms.",
    recentNews: ["Moving its last customers off an older desktop product this year."],
    techSignals: ["Java services", "Angular front end", "Releases once a month"],
    hiringSignals: ["Hiring a release manager"],
  },
  "driftwood.example": {
    domain: "driftwood.example",
    summary: "Driftwood Labs makes a code-review tool for software teams. Its size is not public.",
    recentNews: ["Released a browser version of its tool."],
    techSignals: ["Go services", "Web app"],
    hiringSignals: [],
  },
  "pocketchef.example": {
    domain: "pocketchef.example",
    summary: "PocketChef makes a recipe app for home cooks, paid for by subscriptions from consumers.",
    recentNews: ["Added a meal-planning feature."],
    techSignals: ["Mobile apps", "A web version of the app"],
    hiringSignals: ["Hiring a mobile engineer"],
  },
  "kestrelfirmware.example": {
    domain: "kestrelfirmware.example",
    summary:
      "Kestrel Firmware writes firmware for industrial sensors and licenses it to equipment makers. " +
      "It ships no web application.",
    recentNews: ["Signed a licensing deal with a pump manufacturer."],
    techSignals: ["Embedded C", "Updates delivered on physical media"],
    hiringSignals: ["Hiring embedded engineers"],
  },
  // lumenleads.example has no entry on purpose: research_company returns found: false for it.
};
