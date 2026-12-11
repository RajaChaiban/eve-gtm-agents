// Invented pipeline data for the fictional company Harbor. Every account uses a
// .example domain; no person or company here is real. Nothing is fetched.
//
// FIXTURE_AS_OF is the fixed "today" for every calculation, so answers are the
// same on any day the agent runs. It falls in 2026-Q1 (January to March).
//
// Edge cases on purpose:
//   OPP-1011  closed-lost with amount 0 (logged as a duplicate)
//   OPP-1024  still open although its expected close date has passed
//   OPP-1026  last activity exactly 30 days before the as-of date
//   OPP-1031  last activity exactly 45 days before the as-of date
//   OPP-1028  one deal far larger than the rest
//   OPP-1033, OPP-1038, OPP-1040  no activity ever logged
//   OPP-1037  created on the as-of date
//   OPP-1040  second opportunity on an account that already closed (OPP-1001); closes in Q3
//   Ines Castellanos has already closed more than her Q1 quota
//   Rhea Nakamura is a new rep with open deals and no quota
//   Win rate differs by period (2026-Q1: 7 of 12, all time: 11 of 17), so an
//   answer for the wrong period is visibly wrong

import type { Opportunity, Quota } from "./types.ts";

export const FIXTURE_AS_OF = "2026-03-16";

const DANA = "Dana Whitfield";
const MARCUS = "Marcus Oyelaran";
const INES = "Ines Castellanos";
const THEO = "Theo Lindqvist";
const RHEA = "Rhea Nakamura";

export const QUOTAS: readonly Quota[] = [
  { owner: DANA, quarter: "2026-Q1", amount: 400_000 },
  { owner: MARCUS, quarter: "2026-Q1", amount: 300_000 },
  { owner: INES, quarter: "2026-Q1", amount: 200_000 },
  { owner: THEO, quarter: "2026-Q1", amount: 350_000 },
  { owner: DANA, quarter: "2026-Q2", amount: 420_000 },
  { owner: MARCUS, quarter: "2026-Q2", amount: 300_000 },
  { owner: INES, quarter: "2026-Q2", amount: 220_000 },
  { owner: THEO, quarter: "2026-Q2", amount: 350_000 },
];

type Row = [
  id: string,
  account: string,
  accountDomain: string,
  deal: string,
  owner: string,
  stage: Opportunity["stage"],
  amount: number,
  segment: Opportunity["segment"],
  createdDate: string,
  closeDate: string,
  lastActivityDate: string | null,
];

// prettier-ignore
const ROWS: readonly Row[] = [
  // Closed in 2026-Q1
  ["OPP-1001", "Corvid Labs", "corvidlabs.example", "Platform rollout", DANA, "closed_won", 120_000, "enterprise", "2025-09-02", "2026-01-22", "2026-01-22"],
  ["OPP-1002", "Fennel Health", "fennelhealth.example", "Patient portal hosting", MARCUS, "closed_won", 48_000, "mid_market", "2025-10-14", "2026-01-30", "2026-01-30"],
  ["OPP-1003", "Quillon", "quillon.example", "Annual plan", INES, "closed_won", 90_000, "mid_market", "2025-11-03", "2026-02-06", "2026-02-06"],
  ["OPP-1004", "Brackenridge Data", "brackenridgedata.example", "Preview environments", INES, "closed_won", 75_000, "mid_market", "2025-11-20", "2026-02-19", "2026-02-19"],
  ["OPP-1005", "Pipwick", "pipwick.example", "Team plan", INES, "closed_won", 42_000, "smb", "2025-12-01", "2026-03-03", "2026-03-03"],
  ["OPP-1006", "Halcyon Freight Tech", "halcyonfreight.example", "Dispatch app migration", THEO, "closed_won", 64_000, "mid_market", "2025-10-28", "2026-02-11", "2026-02-11"],
  ["OPP-1007", "Ostrava Systems", "ostravasystems.example", "Team plan", MARCUS, "closed_won", 36_000, "smb", "2025-12-09", "2026-03-10", "2026-03-10"],
  ["OPP-1008", "Larkspur Bio", "larkspurbio.example", "Enterprise agreement", DANA, "closed_lost", 150_000, "enterprise", "2025-08-18", "2026-02-02", "2026-01-28"],
  ["OPP-1009", "Mintleaf", "mintleaf.example", "Starter plan", MARCUS, "closed_lost", 28_000, "smb", "2025-11-11", "2026-01-15", "2026-01-12"],
  ["OPP-1010", "Tessellate", "tessellate.example", "Multi-region deploys", THEO, "closed_lost", 82_000, "mid_market", "2025-09-30", "2026-02-25", "2026-02-20"],
  ["OPP-1011", "Greywater Apps", "greywaterapps.example", "Duplicate of an older record", THEO, "closed_lost", 0, "smb", "2026-01-05", "2026-01-19", "2026-01-19"],
  ["OPP-1012", "Juniper Row", "juniperrow.example", "Starter plan", INES, "closed_lost", 31_000, "smb", "2025-12-15", "2026-03-12", "2026-03-11"],
  // Closed in 2025-Q4
  ["OPP-1013", "Sablewood", "sablewood.example", "Enterprise agreement", DANA, "closed_won", 210_000, "enterprise", "2025-06-10", "2025-11-21", "2025-11-21"],
  ["OPP-1014", "Kestrel Payments", "kestrelpayments.example", "Checkout app hosting", MARCUS, "closed_won", 55_000, "mid_market", "2025-08-04", "2025-10-17", "2025-10-17"],
  ["OPP-1015", "Driftline", "driftline.example", "Annual plan", THEO, "closed_won", 70_000, "mid_market", "2025-07-22", "2025-12-05", "2025-12-05"],
  ["OPP-1016", "Okapi Learning", "okapilearning.example", "Team plan", INES, "closed_won", 24_000, "smb", "2025-09-15", "2025-12-18", "2025-12-18"],
  ["OPP-1017", "Northmoor Robotics", "northmoorrobotics.example", "Fleet console hosting", DANA, "closed_lost", 180_000, "enterprise", "2025-05-12", "2025-12-29", "2025-12-19"],
  // Open, expected to close in 2026-Q1
  ["OPP-1018", "Vantage Loop", "vantageloop.example", "Enterprise agreement", DANA, "negotiation", 135_000, "enterprise", "2025-10-06", "2026-03-27", "2026-03-13"],
  ["OPP-1019", "Ember & Oak Software", "emberandoak.example", "Platform rollout", DANA, "proposal", 95_000, "enterprise", "2025-11-17", "2026-03-31", "2026-03-09"],
  ["OPP-1020", "Sorrel Analytics", "sorrelanalytics.example", "Dashboard hosting", MARCUS, "negotiation", 60_000, "mid_market", "2025-12-02", "2026-03-20", "2026-03-12"],
  ["OPP-1021", "Bluefinch", "bluefinch.example", "Annual plan", MARCUS, "proposal", 45_000, "mid_market", "2026-01-08", "2026-03-28", "2026-02-27"],
  ["OPP-1022", "Tindall Works", "tindallworks.example", "Team plan", MARCUS, "discovery", 38_000, "smb", "2026-01-20", "2026-03-30", "2026-01-29"],
  ["OPP-1023", "Marlowe Cloud", "marlowecloud.example", "Multi-region deploys", THEO, "negotiation", 110_000, "enterprise", "2025-10-21", "2026-03-24", "2026-03-15"],
  ["OPP-1024", "Peregrine Ops", "peregrineops.example", "Annual plan", THEO, "proposal", 72_000, "mid_market", "2025-12-11", "2026-02-27", "2026-02-03"],
  ["OPP-1025", "Cinderbrook", "cinderbrook.example", "Starter plan", INES, "proposal", 26_000, "smb", "2026-01-27", "2026-03-26", "2026-03-10"],
  ["OPP-1026", "Wexcombe Digital", "wexcombedigital.example", "Platform rollout", DANA, "discovery", 160_000, "enterprise", "2025-12-18", "2026-03-31", "2026-02-14"],
  // Open, expected to close in 2026-Q2 or later
  ["OPP-1027", "Alderpoint", "alderpoint.example", "Enterprise agreement", DANA, "proposal", 220_000, "enterprise", "2026-01-12", "2026-05-15", "2026-03-11"],
  ["OPP-1028", "Starling Grid", "starlinggrid.example", "Company-wide migration", DANA, "discovery", 480_000, "enterprise", "2026-02-02", "2026-06-30", "2026-03-05"],
  ["OPP-1029", "Hollis & Reed Tech", "hollisreed.example", "Annual plan", MARCUS, "discovery", 52_000, "mid_market", "2026-02-09", "2026-04-24", "2026-03-06"],
  ["OPP-1030", "Copperline", "copperline.example", "Starter plan", MARCUS, "prospecting", 30_000, "smb", "2026-03-02", "2026-05-29", "2026-03-02"],
  ["OPP-1031", "Thistledown Apps", "thistledownapps.example", "Preview environments", MARCUS, "proposal", 67_000, "mid_market", "2026-01-15", "2026-04-10", "2026-01-30"],
  ["OPP-1032", "Yarrow Systems", "yarrowsystems.example", "Annual plan", THEO, "discovery", 88_000, "mid_market", "2026-02-11", "2026-05-08", "2026-03-12"],
  ["OPP-1033", "Ironbark Software", "ironbarksoftware.example", "Enterprise agreement", THEO, "prospecting", 140_000, "enterprise", "2026-02-24", "2026-06-19", null],
  ["OPP-1034", "Lowtide Labs", "lowtidelabs.example", "Annual plan", THEO, "proposal", 58_000, "mid_market", "2025-12-22", "2026-04-17", "2025-12-30"],
  ["OPP-1035", "Saffron Desk", "saffrondesk.example", "Starter plan", INES, "discovery", 18_000, "smb", "2026-02-17", "2026-04-30", "2026-03-13"],
  ["OPP-1036", "Birchfield", "birchfield.example", "Team plan", INES, "negotiation", 34_000, "smb", "2026-01-06", "2026-04-03", "2026-03-14"],
  ["OPP-1037", "Nettlecombe", "nettlecombe.example", "Starter plan", INES, "prospecting", 22_000, "smb", "2026-03-16", "2026-06-12", "2026-03-16"],
  ["OPP-1038", "Galloway Metrics", "gallowaymetrics.example", "Annual plan", RHEA, "prospecting", 40_000, "mid_market", "2026-03-04", "2026-06-05", null],
  ["OPP-1039", "Fairweather Tools", "fairweathertools.example", "Team plan", RHEA, "discovery", 27_000, "smb", "2026-02-26", "2026-05-22", "2026-03-09"],
  ["OPP-1040", "Corvid Labs", "corvidlabs.example", "Second business unit", DANA, "prospecting", 65_000, "enterprise", "2026-01-05", "2026-07-14", null],
];

export const OPPORTUNITIES: readonly Opportunity[] = ROWS.map(
  ([id, account, accountDomain, deal, owner, stage, amount, segment, createdDate, closeDate, lastActivityDate]) => ({
    id,
    name: `${account} - ${deal}`,
    account,
    accountDomain,
    owner,
    stage,
    amount,
    segment,
    createdDate,
    closeDate,
    lastActivityDate,
  }),
);
