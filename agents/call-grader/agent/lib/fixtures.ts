// Invented call transcripts. Every person and company here is fictional and
// every domain ends in .example, which is reserved and can never resolve.
// The calls are chosen to cover the edge cases the rules must handle; the
// comment above each one says which.

import type { Transcript, Turn } from "./types.ts";

const rep = (name: string, text: string): Turn => ({ speaker: "rep", name, text });
const prospect = (name: string, text: string): Turn => ({ speaker: "prospect", name, text });

export const CALLS: readonly Transcript[] = [
  // A strong discovery call: every criterion has clear evidence, one competitor named once.
  {
    id: "CALL-1001",
    title: "Discovery call with Northgate Ledger",
    date: "2026-03-04",
    rep: "Dana Whitlock",
    account: { name: "Northgate Ledger", domain: "northgateledger.example" },
    turns: [
      rep("Dana Whitlock", "Thanks for making time, Imani. Before I show anything, what prompted the call?"),
      prospect(
        "Imani Brooks",
        "Our deploys are slow and fragile. A release takes about 45 minutes and fails roughly one time in five.",
      ),
      rep("Dana Whitlock", "How do you deploy today? Is that your own scripts or a hosted pipeline?"),
      prospect(
        "Imani Brooks",
        "Our own scripts, on a build server one engineer set up three years ago. He left in January.",
      ),
      rep(
        "Dana Whitlock",
        "So the pain is that releases take 45 minutes, fail one time in five, and nobody owns the scripts anymore. Did I get that right?",
      ),
      prospect("Imani Brooks", "Yes, that is exactly it. And every failure costs somebody an evening."),
      rep("Dana Whitlock", "How many releases a week does that affect?"),
      prospect("Imani Brooks", "About ten. So two bad evenings a week, give or take."),
      rep(
        "Dana Whitlock",
        "Tallgrass Software was in a similar place: home-grown scripts and 40-minute deploys. They moved to Harbor last year and their releases are much shorter now.",
      ),
      prospect("Imani Brooks", "That is the kind of result I would need to show our CTO."),
      rep("Dana Whitlock", "Who else needs to be involved in the decision besides you and the CTO?"),
      prospect("Imani Brooks", "Our head of security, Marcus, signs off on anything that touches production."),
      rep("Dana Whitlock", "Have you looked at anyone else so far?"),
      prospect("Imani Brooks", "We had a demo from Quayside last week. It looked fine, but the pricing was unclear."),
      rep(
        "Dana Whitlock",
        "Understood. Shall we do a technical session with you, Marcus and our solutions engineer on Thursday, March 12 at 10am?",
      ),
      prospect("Imani Brooks", "Thursday March 12 at 10 works. Send the invite."),
    ],
  },

  // A pitch-heavy call: one long rep monologue, almost no questions, a competitor
  // attacked by name, and no next step.
  {
    id: "CALL-1002",
    title: "Intro call with Fernhill Labs",
    date: "2026-03-05",
    rep: "Tobias Reyes",
    account: { name: "Fernhill Labs", domain: "fernhilllabs.example" },
    turns: [
      rep("Tobias Reyes", "Hi Kenji, great to meet you. I have a lot to show you, so let me jump right in."),
      prospect("Kenji Arlt", "Sure. We mostly wanted to understand how preview environments work."),
      rep(
        "Tobias Reyes",
        "Absolutely, and we will get to that. First let me give you the full picture. Harbor is a deployment platform for web apps. " +
          "You connect a repository and every push builds and ships on its own. We have rollbacks in one click, we have build caching, " +
          "we have preview environments for every pull request, we have audit logs, we have single sign-on, and we have regions on " +
          "three continents. Our build system was rewritten last year and it is very fast. We also launched a new dashboard in the " +
          "autumn, with charts for build time and failure rate, and a command line tool that does everything the dashboard does. " +
          "Most teams tell us the dashboard alone is worth it. On top of that we have a marketplace of add-ons for logging and for " +
          "databases, and an API for anything we have not built yet. Honestly, compared with Driftline it is night and day. " +
          "Driftline is slow, their support is poor, and nobody I talk to is happy there.",
      ),
      prospect("Kenji Arlt", "We actually run on Driftline today. It has been fine apart from previews."),
      rep(
        "Tobias Reyes",
        "Right, and that is where we shine. Our previews are better than anything Driftline has. I can send you the comparison sheet.",
      ),
      prospect("Kenji Arlt", "Okay. I have to drop for another meeting in a minute."),
      rep("Tobias Reyes", "No problem. I will send over some material and we can reconnect sometime."),
      prospect("Kenji Arlt", "Sounds good. Thanks."),
    ],
  },

  // A mixed call: good questions, but the pain is never played back, the customer
  // story is vague, and the next step has no date.
  {
    id: "CALL-1003",
    title: "Discovery call with Saltmarsh Systems",
    date: "2026-03-06",
    rep: "Dana Whitlock",
    account: { name: "Saltmarsh Systems", domain: "saltmarsh.example" },
    turns: [
      rep("Dana Whitlock", "Thanks for joining, Oluwaseun. What would make this half hour useful for you?"),
      prospect(
        "Oluwaseun Adeyemi",
        "We are growing from four services to about twenty this year, and our release process will not survive that.",
      ),
      rep("Dana Whitlock", "What does the release process look like right now? Who runs a deploy?"),
      prospect(
        "Oluwaseun Adeyemi",
        "Two platform engineers run every deploy by hand from a checklist. Each one takes them about an hour.",
      ),
      rep("Dana Whitlock", "And how often do you release?"),
      prospect("Oluwaseun Adeyemi", "Twice a week per service. So eight hours a week today, and it only goes up."),
      rep(
        "Dana Whitlock",
        "That makes sense. We work with a lot of companies like yours that outgrew a checklist, and they usually see the benefit quickly.",
      ),
      prospect("Oluwaseun Adeyemi", "Which companies? Anyone our size?"),
      rep("Dana Whitlock", "I can dig out a couple of names for you after the call."),
      prospect("Oluwaseun Adeyemi", "Please do. My VP will ask."),
      rep("Dana Whitlock", "Is your VP the one who signs off on a purchase like this?"),
      prospect("Oluwaseun Adeyemi", "Yes, with finance for anything over our team budget."),
      rep("Dana Whitlock", "Got it. Let's set up a demo for your team next week sometime. I will email you some options."),
      prospect("Oluwaseun Adeyemi", "Fine by me."),
    ],
  },

  // Two reps and two prospects, and competitors named many times by both sides,
  // including the two-word alias "Portico Cloud" and the spelling "Drift Line".
  {
    id: "CALL-1004",
    title: "Technical evaluation call with Larkspur Pay",
    date: "2026-03-09",
    rep: "Mei-Lin Castellanos",
    account: { name: "Larkspur Pay", domain: "larkspurpay.example" },
    turns: [
      rep("Mei-Lin Castellanos", "Thanks both. I have brought Arjun, our solutions engineer. Where does the evaluation stand?"),
      prospect(
        "Henrik Solberg",
        "We are on Driftline today and we are comparing you with Portico Cloud. Portico is cheaper on paper.",
      ),
      rep("Mei-Lin Castellanos", "What is pushing you off Driftline in the first place?"),
      prospect(
        "Farah Qureshi",
        "Audit. We are a payments company, and Drift Line cannot show who approved a release. Our auditors flagged it twice last year.",
      ),
      rep(
        "Mei-Lin Castellanos",
        "So the driver is not speed, it is that you cannot prove who approved each release, and the auditors have flagged it twice. Is that fair?",
      ),
      prospect("Farah Qureshi", "That is fair. Speed would be a bonus."),
      rep("Arjun Mehta", "How are releases approved today? Is it a ticket, a chat message, something in the pipeline?"),
      prospect("Farah Qureshi", "A chat message, then someone presses the button in Driftline. Nothing links the two."),
      rep(
        "Arjun Mehta",
        "Copperline Health had the same finding from their auditors. They use Harbor's approval step, so every release carries the approver's name and the time.",
      ),
      prospect("Henrik Solberg", "Does Portico Cloud not do that as well?"),
      rep(
        "Mei-Lin Castellanos",
        "I would rather not speak for Portico. I would ask them to show you an approval record exported for an auditor, and ask us for the same.",
      ),
      prospect("Henrik Solberg", "Reasonable."),
      rep("Mei-Lin Castellanos", "Besides the two of you, who decides between us and Portico?"),
      prospect("Henrik Solberg", "Our CTO decides. Compliance has a veto."),
      rep(
        "Mei-Lin Castellanos",
        "Then let us run a proof of concept on one service. Can we kick it off on Monday, March 16, with compliance in the room?",
      ),
      prospect("Farah Qureshi", "Monday the 16th works. I will bring compliance."),
    ],
  },

  // A voicemail: one rep turn, no prospect speech. Not gradable.
  {
    id: "CALL-1005",
    title: "Voicemail for Juniper Row",
    date: "2026-03-10",
    rep: "Tobias Reyes",
    account: { name: "Juniper Row", domain: "juniperrow.example" },
    turns: [
      rep(
        "Tobias Reyes",
        "Hi Camille, this is Tobias from Harbor. Sorry I missed you. I will try again on Wednesday, or you can reach me by email. Thanks!",
      ),
    ],
  },

  // The recording failed: no turns at all. Not gradable.
  {
    id: "CALL-1006",
    title: "Discovery call with Bellwether Freight (recording failed)",
    date: "2026-03-10",
    rep: "Mei-Lin Castellanos",
    account: { name: "Bellwether Freight", domain: "bellwetherfreight.example" },
    turns: [],
  },

  // The prospect does most of the talking and the rep asks many short questions.
  // The transcript tool exported curly quotes, a long dash and doubled spaces,
  // so quote matching has to ignore those. No customer story is told.
  {
    id: "CALL-1007",
    title: "Discovery call with Okonjo & Vane",
    date: "2026-03-11",
    rep: "Dana Whitlock",
    account: { name: "Okonjo & Vane", domain: "okonjovane.example" },
    turns: [
      rep("Dana Whitlock", "Thanks, Rosalind. What’s going on with releases at the moment?"),
      prospect(
        "Rosalind Vane",
        "Where do I start. We have one staging environment and eleven developers, so people queue for it. " +
          "Last sprint three features slipped because staging was “taken”. Then on release day we merge everything at once and hope. " +
          "Two weeks ago a release took the booking page down for ninety minutes — on a Friday afternoon.",
      ),
      rep("Dana Whitlock", "Ninety minutes on a Friday. What did that cost you?"),
      prospect(
        "Rosalind Vane",
        "We refunded about forty bookings, and I spent the weekend writing to customers.  It’s the second outage this quarter.",
      ),
      rep("Dana Whitlock", "How does code get from a merge to production today?"),
      prospect(
        "Rosalind Vane",
        "A pipeline that our first engineer wrote. It builds, runs half the tests, and copies files to two servers. Nobody likes touching it.",
      ),
      rep("Dana Whitlock", "Who would have to agree before you changed it?"),
      prospect("Rosalind Vane", "Me and our CEO. She will want to know it does not put bookings at risk again."),
      rep(
        "Dana Whitlock",
        "Let me check I have it: one shared staging environment is making features slip, and big-bang releases have caused two outages this quarter. Is that right?",
      ),
      prospect("Rosalind Vane", "That’s it exactly."),
      rep("Dana Whitlock", "Would a preview environment per pull request change the queueing?"),
      prospect("Rosalind Vane", "It would remove it, I think. I would want to see it with our app."),
      rep("Dana Whitlock", "Can I show you that with your own repository on Tuesday, March 17 at 2pm?"),
      prospect("Rosalind Vane", "Tuesday at 2 is fine. I’ll invite our CEO."),
    ],
  },

  // An expansion call with an existing customer. The pain is confirmed but the
  // call ends on the prospect's "I will get back to you", so the next step is open.
  {
    id: "CALL-1008",
    title: "Expansion call with Brightwell Analytics",
    date: "2026-03-12",
    rep: "Mei-Lin Castellanos",
    account: { name: "Brightwell Analytics", domain: "brightwell.example" },
    turns: [
      rep("Mei-Lin Castellanos", "Good to see you again, Mara. You mentioned the data team wants to come onto Harbor?"),
      prospect(
        "Mara Osei",
        "Yes. The product teams deploy on Harbor and it is smooth. The data team still ships their dashboards by hand, about once a month.",
      ),
      rep("Mei-Lin Castellanos", "What happens when they ship by hand?"),
      prospect("Mara Osei", "It takes one analyst most of a day, and the last two releases broke a customer report."),
      rep(
        "Mei-Lin Castellanos",
        "So a monthly release eats a day of an analyst's time and has broken a customer report twice. Have I understood that correctly?",
      ),
      prospect("Mara Osei", "Yes. And they would like to release weekly, which they cannot do like this."),
      rep("Mei-Lin Castellanos", "How many people are on the data team?"),
      prospect("Mara Osei", "Nine."),
      rep(
        "Mei-Lin Castellanos",
        "Nine more seats would move you to the next plan tier. I can put together a quote for that.",
      ),
      prospect("Mara Osei", "Let me check with my team and get back to you."),
      rep("Mei-Lin Castellanos", "Of course. Talk soon."),
    ],
  },

  // A short call that is still gradable: the prospect cuts it off, and the only
  // thing the rep secures is a callback with a date.
  {
    id: "CALL-1009",
    title: "Cold call to Hollis & Marrow",
    date: "2026-03-13",
    rep: "Tobias Reyes",
    account: { name: "Hollis & Marrow", domain: "hollismarrow.example" },
    turns: [
      rep("Tobias Reyes", "Hi Desmond, it's Tobias from Harbor. Did I catch you at a bad time?"),
      prospect("Desmond Achterberg", "A bit, yes. I have two minutes. What is this about?"),
      rep(
        "Tobias Reyes",
        "Harbor is a deployment platform for web apps. I saw you are hiring platform engineers and wondered how releases are going.",
      ),
      prospect("Desmond Achterberg", "Releases are painful, honestly, but I cannot get into it now."),
      rep("Tobias Reyes", "Understood. Could I call you back on Thursday at 4pm for fifteen minutes?"),
      prospect("Desmond Achterberg", "Thursday at 4 is fine. Send me a calendar invite."),
    ],
  },

  // The rep plays the prospect's words back verbatim, so the same quote is in a
  // prospect turn and a later rep turn. "24/7" comes up near the close and is not
  // a date; the only date is an ordinal ("March 19th"), said by the prospect.
  {
    id: "CALL-1010",
    title: "Discovery call with Quillon Maps",
    date: "2026-03-16",
    rep: "Mei-Lin Castellanos",
    account: { name: "Quillon Maps", domain: "quillonmaps.example" },
    turns: [
      rep("Mei-Lin Castellanos", "Thanks for the time, Priyanka. What made you take this call?"),
      prospect(
        "Priyanka Lindqvist",
        "Honestly, our deploys take forty five minutes every time, and the team has stopped shipping on Fridays.",
      ),
      rep(
        "Mei-Lin Castellanos",
        "So our deploys take forty five minutes every time, and that has cost you your Fridays. Is that right?",
      ),
      prospect("Priyanka Lindqvist", "That is right. Who picks up if something breaks at night?"),
      rep(
        "Mei-Lin Castellanos",
        "Our support team is there 24/7 if you need us. Brightwell Analytics leans on that with one small platform team.",
      ),
      prospect("Priyanka Lindqvist", "Good. Can we see a demo with our lead engineer?"),
      rep("Mei-Lin Castellanos", "Of course. Would next week suit you?"),
      prospect("Priyanka Lindqvist", "Yes. March 19th at 10am works for us."),
      rep("Mei-Lin Castellanos", "Great, I will send the invite today."),
    ],
  },

  // Both sides spoke, but the prospect ends it after a few words: too short to
  // grade, though neither side is empty.
  {
    id: "CALL-1011",
    title: "Cold call to Ashgrove Studio",
    date: "2026-03-17",
    rep: "Mei-Lin Castellanos",
    account: { name: "Ashgrove Studio", domain: "ashgrove.example" },
    turns: [
      rep("Mei-Lin Castellanos", "Hi Theo, it's Mei-Lin from Harbor. Is now a good time?"),
      prospect("Theo Marchetti", "Not really. Can you email me instead?"),
      rep("Mei-Lin Castellanos", "Of course. I will send a short note today."),
      prospect("Theo Marchetti", "Thanks. Bye."),
    ],
  },
];
