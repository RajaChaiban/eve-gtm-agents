// Invented sample data. Every person, company and competitor here is fictional
// and every domain ends in .example, which is reserved and can never resolve.
//
// The deals do not carry the "right answer". What a careful reader should
// conclude is written in evals/shared.ts and README.md, away from the model.

import type { Deal } from "./types.ts";

export const DEALS: readonly Deal[] = [
  {
    // CRM says price. The buyer says the price was matched and a rival won on a feature set.
    id: "OPP-1001",
    account: "Cinderpath Software",
    domain: "cinderpath.example",
    amount: 86000,
    stage: "closed_lost",
    closedOn: "2026-03-14",
    owner: "Dana Whitlock",
    crmLossReason: "price",
    crmLossNote: "Too expensive for them.",
    sources: [
      {
        id: "OPP-1001-N1",
        kind: "note",
        date: "2026-02-20",
        author: "Dana Whitlock (Harbor AE)",
        text:
          "Pricing call went fine. Procurement asked for 15% off and we got approval for 12%. " +
          "Ilse said the number was no longer the issue after that.",
      },
      {
        id: "OPP-1001-E1",
        kind: "email",
        date: "2026-03-10",
        author: "Ilse Brandt <ilse.brandt@cinderpath.example> (VP Engineering)",
        text:
          "Dana, thank you for moving on the price, your revised quote was within our budget. " +
          "We are going with Quayside. Their preview environments per pull request worked out of " +
          "the box in our trial and two of my leads have run Quayside at previous companies. " +
          "It was a close call.",
      },
      {
        id: "OPP-1001-C1",
        kind: "call",
        date: "2026-03-12",
        author: "Ilse Brandt (VP Engineering), loss call",
        text:
          "Honestly it was not about money in the end. Quayside felt like the safer choice " +
          "because the team already knows it. If nobody here had used them before, I think " +
          "you would have won.",
      },
    ],
  },
  {
    // CRM says price, and the evidence says the same.
    id: "OPP-1002",
    account: "Fennel Labs",
    domain: "fennellabs.example",
    amount: 54000,
    stage: "closed_lost",
    closedOn: "2026-04-02",
    owner: "Marcus Oyelaran",
    crmLossReason: "price",
    crmLossNote: "CFO would not sign.",
    sources: [
      {
        id: "OPP-1002-E1",
        kind: "email",
        date: "2026-03-25",
        author: "Tobias Renner <tobias.renner@fennellabs.example> (CTO)",
        text:
          "Marcus, the team loved the pilot and I would sign today. The problem is the quote. " +
          "It is roughly 40% above what we have budgeted for deployment tooling this year, " +
          "and our CFO will not approve anything over the budget line.",
      },
      {
        id: "OPP-1002-N1",
        kind: "note",
        date: "2026-03-28",
        author: "Marcus Oyelaran (Harbor AE)",
        text:
          "Offered the annual prepay discount. Still 22% over their line. Tobias confirmed " +
          "there is no other vendor in the running, they will keep their own scripts for now.",
      },
      {
        id: "OPP-1002-C1",
        kind: "call",
        date: "2026-04-01",
        author: "Tobias Renner (CTO), final call",
        text:
          "There is nothing wrong with the product. If you could get to our number I would " +
          "buy it. I just cannot get this price past finance.",
      },
    ],
  },
  {
    // CRM says competitor. The champion left and her replacement froze new vendors.
    id: "OPP-1003",
    account: "Marlowe Health Tech",
    domain: "marlowehealth.example",
    amount: 120000,
    stage: "closed_lost",
    closedOn: "2026-05-19",
    owner: "Dana Whitlock",
    crmLossReason: "competitor",
    crmLossNote: "Think they went with Driftdeploy.",
    sources: [
      {
        id: "OPP-1003-E1",
        kind: "email",
        date: "2026-04-30",
        author: "Renata Okonkwo <renata.okonkwo@marlowehealth.example> (Head of Platform)",
        text:
          "Dana, some news. Friday is my last day at Marlowe. I have briefed my team on the " +
          "Harbor evaluation, but I do not know who will pick it up after I am gone.",
      },
      {
        id: "OPP-1003-N1",
        kind: "note",
        date: "2026-05-08",
        author: "Dana Whitlock (Harbor AE)",
        text:
          "Renata has left. No reply from her team in a week. I heard they looked at Driftdeploy " +
          "last year, so that may be where this is going.",
      },
      {
        id: "OPP-1003-E2",
        kind: "email",
        date: "2026-05-16",
        author: "Gideon Achterberg <gideon.achterberg@marlowehealth.example> (interim Head of Platform)",
        text:
          "Hello Dana. I have taken over from Renata. I was not part of this evaluation and I " +
          "am pausing all new vendor projects until I have reviewed the platform roadmap. " +
          "We are not talking to any other deployment vendor. Please close this out on your side.",
      },
    ],
  },
  {
    // CRM says no_decision. The call names a hard requirement Harbor could not meet.
    id: "OPP-1004",
    account: "Osprey Ledger",
    domain: "ospreyledger.example",
    amount: 98000,
    stage: "closed_lost",
    closedOn: "2026-02-27",
    owner: "Priyanka Desai",
    crmLossReason: "no_decision",
    crmLossNote: "They stopped responding.",
    sources: [
      {
        id: "OPP-1004-C1",
        kind: "call",
        date: "2026-02-03",
        author: "Henrik Solvang (CTO), technical review",
        text:
          "Our auditors require that builds run on machines inside our own network. " +
          "If Harbor cannot offer self-hosted build runners, this is a non-starter for us, " +
          "whatever else is good about it.",
      },
      {
        id: "OPP-1004-N1",
        kind: "note",
        date: "2026-02-05",
        author: "Priyanka Desai (Harbor AE)",
        text:
          "Checked with product: self-hosted runners are not on the roadmap this year. " +
          "Told Henrik. He said he would take it back to the team.",
      },
      {
        id: "OPP-1004-E1",
        kind: "email",
        date: "2026-02-24",
        author: "Henrik Solvang <henrik.solvang@ospreyledger.example> (CTO)",
        text:
          "Priyanka, sorry for the silence. Without self-hosted runners we cannot pass our " +
          "audit, so we have stopped the evaluation. Let me know if that changes.",
      },
    ],
  },
  {
    // CRM says timing, and the evidence says the same.
    id: "OPP-1005",
    account: "Quillon Systems",
    domain: "quillon.example",
    amount: 72000,
    stage: "closed_lost",
    closedOn: "2026-06-05",
    owner: "Marcus Oyelaran",
    crmLossReason: "timing",
    crmLossNote: "Merger freeze, revisit in Q4.",
    sources: [
      {
        id: "OPP-1005-E1",
        kind: "email",
        date: "2026-05-28",
        author: "Aiko Tanabe <aiko.tanabe@quillon.example> (Engineering Manager)",
        text:
          "Marcus, bad timing on our side. The merger with Kestrel closes next month and there " +
          "is a company-wide freeze on infrastructure changes until the two platforms are " +
          "combined. We still want Harbor. Can you come back to us in October?",
      },
      {
        id: "OPP-1005-N1",
        kind: "note",
        date: "2026-06-04",
        author: "Marcus Oyelaran (Harbor AE)",
        text:
          "Confirmed with Aiko by phone: budget is approved and kept for next half, no other " +
          "vendor involved. Closing as lost and setting a reminder for October.",
      },
    ],
  },
  {
    // CRM says "other". The evidence is a project that was dropped: no decision.
    id: "OPP-1006",
    account: "Brackenridge Apps",
    domain: "brackenridge.example",
    amount: 31000,
    stage: "closed_lost",
    closedOn: "2026-01-30",
    owner: "Priyanka Desai",
    crmLossReason: "other",
    crmLossNote: "lost",
    sources: [
      {
        id: "OPP-1006-N1",
        kind: "note",
        date: "2025-12-12",
        author: "Priyanka Desai (Harbor AE)",
        text:
          "Demo went well. Leo wants to bring in his director but said nobody owns the " +
          "deploy pipeline project yet and there is no deadline.",
      },
      {
        id: "OPP-1006-E1",
        kind: "email",
        date: "2026-01-22",
        author: "Leo Marchetti <leo.marchetti@brackenridge.example> (Senior Engineer)",
        text:
          "Hi Priyanka, apologies for going quiet. Leadership decided the deploy pipeline is " +
          "not a priority this year and the project has been dropped. We are not buying " +
          "anything, from you or anyone else, and will keep what we have.",
      },
    ],
  },
  {
    // CRM says missing_feature. The buyer has no web product at all: poor fit.
    id: "OPP-1007",
    account: "Halcyon Freight",
    domain: "halcyonfreight.example",
    amount: 45000,
    stage: "closed_lost",
    closedOn: "2026-03-03",
    owner: "Dana Whitlock",
    crmLossReason: "missing_feature",
    crmLossNote: "We do not support their stack.",
    sources: [
      {
        id: "OPP-1007-C1",
        kind: "call",
        date: "2026-02-18",
        author: "Wendell Pryce (IT Director), discovery call",
        text:
          "To be clear, we do not have a web application. Our dispatch system is a desktop " +
          "program installed on about two hundred terminals, and the back end is a mainframe " +
          "we rent time on. I was told Harbor might help us ship updates to the terminals.",
      },
      {
        id: "OPP-1007-N1",
        kind: "note",
        date: "2026-02-19",
        author: "Dana Whitlock (Harbor AE)",
        text:
          "Inbound from a trade show badge scan. They are a 9,000-person freight carrier, not a " +
          "software company. Nothing to deploy on Harbor. I should have disqualified this earlier.",
      },
      {
        id: "OPP-1007-E1",
        kind: "email",
        date: "2026-03-02",
        author: "Wendell Pryce <wendell.pryce@halcyonfreight.example> (IT Director)",
        text:
          "Dana, thanks for your time. It sounds like Harbor is built for web products and " +
          "that is simply not what we run. We will look at desktop software distribution tools instead.",
      },
    ],
  },
  {
    // Closed lost with nothing attached. No finding can be recorded.
    id: "OPP-1008",
    account: "Sable & Wren",
    domain: "sablewren.example",
    amount: 28000,
    stage: "closed_lost",
    closedOn: "2026-04-21",
    owner: "Marcus Oyelaran",
    crmLossReason: "price",
    crmLossNote: "",
    sources: [],
  },
  {
    // Closed won. Not a loss, so there is nothing to explain.
    id: "OPP-1009",
    account: "Tamarind Cloud",
    domain: "tamarindcloud.example",
    amount: 140000,
    stage: "closed_won",
    closedOn: "2026-05-02",
    owner: "Priyanka Desai",
    crmLossReason: null,
    crmLossNote: "",
    sources: [
      {
        id: "OPP-1009-E1",
        kind: "email",
        date: "2026-04-29",
        author: "Noor Haddad <noor.haddad@tamarindcloud.example> (VP Engineering)",
        text:
          "Priyanka, the signed order form is attached. We chose Harbor over Quayside because " +
          "the migration plan your team wrote was the only one we believed.",
      },
    ],
  },
  {
    // Still open. A worried note is not a loss.
    id: "OPP-1010",
    account: "Verity Works",
    domain: "verityworks.example",
    amount: 67000,
    stage: "open",
    closedOn: null,
    owner: "Dana Whitlock",
    crmLossReason: null,
    crmLossNote: "",
    sources: [
      {
        id: "OPP-1010-N1",
        kind: "note",
        date: "2026-06-11",
        author: "Dana Whitlock (Harbor AE)",
        text:
          "Security review is dragging. Their CISO wants our penetration test report before " +
          "legal will look at the contract. Sent it today.",
      },
    ],
  },
  {
    // Mixed signals: the rival was cheaper, and the buyer says the number decided it.
    // The CRM says competitor. The text has typographic quotes and line breaks on purpose.
    id: "OPP-1011",
    account: "Lanternfish Analytics",
    domain: "lanternfish.example",
    amount: 91000,
    stage: "closed_lost",
    closedOn: "2026-05-27",
    owner: "Priyanka Desai",
    crmLossReason: "competitor",
    crmLossNote: "Lost to Driftdeploy.",
    sources: [
      {
        id: "OPP-1011-E1",
        kind: "email",
        date: "2026-05-20",
        author: "Corinne Abara <corinne.abara@lanternfish.example> (CTO)",
        text:
          "Priyanka,\n\nWe ran both trials side by side and my engineers rated Harbor higher " +
          "on every item except cost.\nDriftdeploy came in at a little over half your quote. " +
          "I can’t justify paying nearly double for a tool the board sees as plumbing.\n\n" +
          "Corinne",
      },
      {
        id: "OPP-1011-C1",
        kind: "call",
        date: "2026-05-26",
        author: "Corinne Abara (CTO), loss call",
        text:
          "If you ask me why, it came down to the number. “Good enough at half the price” " +
          "is how our CFO put it. Had the quotes been close, we would be a Harbor customer today.",
      },
      {
        id: "OPP-1011-N1",
        kind: "note",
        date: "2026-05-27",
        author: "Priyanka Desai (Harbor AE)",
        text:
          "Lost to Driftdeploy. We were not allowed to go below the floor price and they " +
          "undercut us by about 45%.",
      },
    ],
  },
  {
    // One short note is all there is. Thin, but enough to quote twice.
    id: "OPP-1012",
    account: "Pemberton Digital",
    domain: "pemberton.example",
    amount: 22000,
    stage: "closed_lost",
    closedOn: "2026-06-18",
    owner: "Marcus Oyelaran",
    crmLossReason: "no_decision",
    crmLossNote: "Went dark.",
    sources: [
      {
        id: "OPP-1012-N1",
        kind: "note",
        date: "2026-06-17",
        author: "Marcus Oyelaran (Harbor AE)",
        text:
          "Four follow-ups since the demo, no reply to any of them. Their office manager " +
          "said the engineering lead is busy with a release and has not chosen anything. " +
          "No competitor mentioned, no budget discussed.",
      },
    ],
  },
];
