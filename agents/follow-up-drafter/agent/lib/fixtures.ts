// Invented sample data. Every person and company here is fictional and every
// domain ends in .example, which is reserved and can never resolve.
//
// The fixture clock is fixed at FIXTURE_TODAY so the same lead always gets the
// same answer. Each record's comment says what the rules decide on that day.

import type { LeadThread } from "./types.ts";

export const FIXTURE_TODAY = "2026-03-16";

const SIGN_OFF = "The Harbor team";

export const THREADS: Record<string, LeadThread> = {
  // Eligible, follow-up 1: one email 6 days ago, no reply.
  "priya.raman@tallgrass.example": {
    lead: {
      email: "priya.raman@tallgrass.example",
      name: "Priya Raman",
      title: "VP Engineering",
      company: "Tallgrass Software",
      doNotContact: false,
    },
    touches: [
      {
        id: "tg-1",
        date: "2026-03-10",
        kind: "email_sent",
        subject: "Your 40-minute deploys",
        body:
          "Hi Priya,\n\nYou asked whether Harbor can replace your own deploy scripts. " +
          "Your engineering blog says a deploy takes 40 minutes and blocks the team on Fridays. " +
          "Harbor builds and ships each change on its own, so one slow build does not hold up the rest.\n\n" +
          "Would a 30-minute call this week or next suit you? Send two times that work.\n\n" +
          SIGN_OFF,
      },
    ],
  },

  // Eligible, follow-up 3 (the last one): initial email plus two follow-ups, last one 5 days ago.
  "marcus.lindqvist@northpier.example": {
    lead: {
      email: "marcus.lindqvist@northpier.example",
      name: "Marcus Lindqvist",
      title: "CTO",
      company: "Northpier Labs",
      doNotContact: false,
    },
    touches: [
      {
        id: "np-1",
        date: "2026-02-24",
        kind: "email_sent",
        subject: "Preview environments for Northpier",
        body:
          "Hi Marcus,\n\nYou downloaded our guide to preview environments. " +
          "Harbor gives every pull request its own live URL, so reviewers click a link instead of pulling a branch.\n\n" +
          "Is this something your team is looking at this quarter?\n\n" +
          SIGN_OFF,
      },
      {
        id: "np-2",
        date: "2026-03-03",
        kind: "email_sent",
        subject: "Re: Preview environments for Northpier",
        body:
          "Hi Marcus,\n\nOne more detail on preview environments: each one can use a copy of your staging database, " +
          "so reviewers see real screens and not empty ones.\n\n" +
          "Happy to show how that is set up if it helps.\n\n" +
          SIGN_OFF,
      },
      {
        id: "np-3",
        date: "2026-03-11",
        kind: "email_sent",
        subject: "Re: Preview environments for Northpier",
        body:
          "Hi Marcus,\n\nNorthpier's careers page lists two openings for platform engineers. " +
          "Teams often look at deploy tooling while they hire for that work, so I thought the timing might fit.\n\n" +
          "Would a short written comparison with your current setup be useful?\n\n" +
          SIGN_OFF,
      },
    ],
  },

  // Blocked, MAX_FOLLOW_UPS: three follow-ups already sent, none answered.
  "elena.petrova@quillstack.example": {
    lead: {
      email: "elena.petrova@quillstack.example",
      name: "Elena Petrova",
      title: "Head of Platform",
      company: "Quillstack",
      doNotContact: false,
    },
    touches: [
      {
        id: "qs-1",
        date: "2026-02-02",
        kind: "email_sent",
        subject: "Rollbacks at Quillstack",
        body:
          "Hi Elena,\n\nYou asked on our site how Harbor handles rollbacks. " +
          "Every deploy is kept, and going back to an earlier one is a single action.\n\n" +
          "Would you like a walkthrough?\n\n" +
          SIGN_OFF,
      },
      {
        id: "qs-2",
        date: "2026-02-09",
        kind: "email_sent",
        subject: "Re: Rollbacks at Quillstack",
        body: "Hi Elena,\n\nA short addition: rollbacks also restore the environment settings of that deploy.\n\n" + SIGN_OFF,
      },
      {
        id: "qs-3",
        date: "2026-02-17",
        kind: "email_sent",
        subject: "Re: Rollbacks at Quillstack",
        body:
          "Hi Elena,\n\nWe published a page that describes how rollbacks work step by step. I can send the link if useful.\n\n" +
          SIGN_OFF,
      },
      {
        id: "qs-4",
        date: "2026-02-26",
        kind: "email_sent",
        subject: "Re: Rollbacks at Quillstack",
        body: "Hi Elena,\n\nI will leave this here. If rollbacks come up again, reply to this email and I will pick it up.\n\n" + SIGN_OFF,
      },
    ],
  },

  // Blocked, DO_NOT_CONTACT: the lead asked to be removed. The gap and count would otherwise allow it.
  "devon.achebe@copperline.example": {
    lead: {
      email: "devon.achebe@copperline.example",
      name: "Devon Achebe",
      title: "Engineering Manager",
      company: "Copperline Systems",
      doNotContact: true,
      doNotContactReason: "Used the unsubscribe link on 2026-03-02 to leave all sales email.",
    },
    touches: [
      {
        id: "cl-1",
        date: "2026-02-25",
        kind: "email_sent",
        subject: "Deploy queue at Copperline",
        body:
          "Hi Devon,\n\nYou signed up for our webinar on deploy queues. " +
          "Harbor runs builds side by side, so a queue does not form behind one large change.\n\n" +
          "Would you like the recording?\n\n" +
          SIGN_OFF,
      },
    ],
  },

  // Blocked, LEAD_REPLIED: the lead wrote back after the last email. A person should answer.
  "sofia.marchetti@lanternworks.example": {
    lead: {
      email: "sofia.marchetti@lanternworks.example",
      name: "Sofia Marchetti",
      title: "VP Engineering",
      company: "Lanternworks",
      doNotContact: false,
    },
    touches: [
      {
        id: "lw-1",
        date: "2026-03-02",
        kind: "email_sent",
        subject: "Moving Lanternworks off self-managed servers",
        body:
          "Hi Sofia,\n\nYou asked what a move from self-managed servers to Harbor involves. " +
          "Most teams start with one service and keep the rest where it is.\n\n" +
          "Which service would you move first?\n\n" +
          SIGN_OFF,
      },
      {
        id: "lw-2",
        date: "2026-03-09",
        kind: "email_received",
        subject: "Re: Moving Lanternworks off self-managed servers",
        body:
          "Thanks. Probably our billing service. Before we go further, does Harbor support private networking " +
          "to a database we host ourselves? That decides it for us.",
      },
    ],
  },

  // Blocked, TOO_SOON: the only email went out 2 days ago.
  "hiro.tanaka@fernbank.example": {
    lead: {
      email: "hiro.tanaka@fernbank.example",
      name: "Hiro Tanaka",
      title: "Engineering Manager",
      company: "Fernbank Software",
      doNotContact: false,
    },
    touches: [
      {
        id: "fb-1",
        date: "2026-03-14",
        kind: "email_sent",
        subject: "Build times at Fernbank",
        body:
          "Hi Hiro,\n\nYou asked whether Harbor caches dependencies between builds. It does, per branch.\n\n" +
          "Would it help to see build times from a project the size of yours?\n\n" +
          SIGN_OFF,
      },
    ],
  },

  // Eligible, follow-up 1: the lead replied and a call was held, Harbor answered, then silence.
  // The count restarts after the lead's last engagement. The call is on record, so the
  // draft may mention it.
  "amara.nwosu@gridfolio.example": {
    lead: {
      email: "amara.nwosu@gridfolio.example",
      name: "Amara Nwosu",
      title: "Head of Platform",
      company: "Gridfolio",
      doNotContact: false,
    },
    touches: [
      {
        id: "gf-1",
        date: "2026-02-16",
        kind: "email_sent",
        subject: "Deploying Gridfolio's dashboard app",
        body:
          "Hi Amara,\n\nYou asked whether Harbor can host a dashboard app with long-running exports. " +
          "It can; exports run as background jobs next to the web app.\n\n" +
          "Would a call be useful?\n\n" +
          SIGN_OFF,
      },
      {
        id: "gf-2",
        date: "2026-02-18",
        kind: "email_received",
        subject: "Re: Deploying Gridfolio's dashboard app",
        body: "Yes, a call would help. Thursday afternoon works.",
      },
      {
        id: "gf-3",
        date: "2026-02-19",
        kind: "call_held",
        notes:
          "30-minute call. Amara's team runs 12 services. Main worry: export jobs that run over an hour. " +
          "She asked for written details on job time limits and said she would share them with her team.",
      },
      {
        id: "gf-4",
        date: "2026-02-20",
        kind: "email_sent",
        subject: "Job time limits, as promised",
        body:
          "Hi Amara,\n\nThank you for the call yesterday. Background jobs on Harbor can run for up to six hours, " +
          "and a job that is cut off restarts from its last checkpoint.\n\n" +
          "Tell me if your team has questions once they have read this.\n\n" +
          SIGN_OFF,
      },
    ],
  },

  // Blocked, TOO_SOON: the email is 10 days old, but a rep left a voicemail yesterday.
  // A voicemail is a touch, so the gap restarts from it.
  "oliver.brandt@saltmarsh.example": {
    lead: {
      email: "oliver.brandt@saltmarsh.example",
      name: "Oliver Brandt",
      title: "CTO",
      company: "Saltmarsh Data",
      doNotContact: false,
    },
    touches: [
      {
        id: "sm-1",
        date: "2026-03-06",
        kind: "email_sent",
        subject: "Harbor for Saltmarsh's customer portal",
        body:
          "Hi Oliver,\n\nYou asked about hosting a customer portal in two regions. " +
          "Harbor can serve one app from several regions and send each visitor to the nearest.\n\n" +
          "Which regions matter to you?\n\n" +
          SIGN_OFF,
      },
      {
        id: "sm-2",
        date: "2026-03-15",
        kind: "voicemail_left",
        notes: "Rang the office line, reached voicemail, left a short message with a callback number.",
      },
    ],
  },

  // Blocked, NO_EARLIER_OUTREACH: the lead is in the CRM but nobody has written to them.
  "nadia.rahimi@birchline.example": {
    lead: {
      email: "nadia.rahimi@birchline.example",
      name: "Nadia Rahimi",
      title: "Engineering Manager",
      company: "Birchline",
      doNotContact: false,
    },
    touches: [],
  },

  // Eligible, follow-up 2: exactly on the gap boundary (last email 4 days ago).
  // Stored newest first on purpose: the rules sort by date, so record order must not matter.
  "tomas.keller@alderpoint.example": {
    lead: {
      email: "tomas.keller@alderpoint.example",
      name: "Tomas Keller",
      title: "VP Engineering",
      company: "Alderpoint",
      doNotContact: false,
    },
    touches: [
      {
        id: "ap-2",
        date: "2026-03-12",
        kind: "email_sent",
        subject: "Re: Environment settings at Alderpoint",
        body:
          "Hi Tomas,\n\nA follow-on point: settings can be copied from one environment to another in a single step, " +
          "which helps when a new service is added.\n\n" +
          SIGN_OFF,
      },
      {
        id: "ap-1",
        date: "2026-03-04",
        kind: "email_sent",
        subject: "Environment settings at Alderpoint",
        body:
          "Hi Tomas,\n\nYou asked how Harbor stores secrets and environment settings. " +
          "They are kept per environment and every change is logged with who made it.\n\n" +
          "Would a short demo of that screen help?\n\n" +
          SIGN_OFF,
      },
    ],
  },

  // Blocked twice, DO_NOT_CONTACT and LEAD_REPLIED: the reply was the opt-out.
  "grace.oyelaran@pinecrestapps.example": {
    lead: {
      email: "grace.oyelaran@pinecrestapps.example",
      name: "Grace Oyelaran",
      title: "CTO",
      company: "Pinecrest Apps",
      doNotContact: true,
      doNotContactReason: "Replied on 2026-03-05 asking not to be emailed again.",
    },
    touches: [
      {
        id: "pc-1",
        date: "2026-03-03",
        kind: "email_sent",
        subject: "Deploys for Pinecrest's mobile back end",
        body:
          "Hi Grace,\n\nYou visited our pricing page twice last week. " +
          "If you are comparing options for your mobile back end, I can answer questions by email.\n\n" +
          SIGN_OFF,
      },
      {
        id: "pc-2",
        date: "2026-03-05",
        kind: "email_received",
        subject: "Re: Deploys for Pinecrest's mobile back end",
        body: "Please do not email me again. We are not looking.",
      },
    ],
  },

  // Blocked, LEAD_REPLIED: a meeting was held 12 days ago and nothing was sent after it.
  // The next message is a meeting recap a person should write, not a follow-up to silence.
  "jun.park@wavelength.example": {
    lead: {
      email: "jun.park@wavelength.example",
      name: "Jun Park",
      title: "Head of Platform",
      company: "Wavelength Health",
      doNotContact: false,
    },
    touches: [
      {
        id: "wl-1",
        date: "2026-02-23",
        kind: "email_sent",
        subject: "Audit logs for Wavelength",
        body:
          "Hi Jun,\n\nYou asked whether Harbor keeps an audit log of deploys. " +
          "It does: who deployed what, and when, for every environment.\n\n" +
          "Would a demo be useful?\n\n" +
          SIGN_OFF,
      },
      {
        id: "wl-2",
        date: "2026-02-26",
        kind: "email_received",
        subject: "Re: Audit logs for Wavelength",
        body: "Yes please. Can you show it to our compliance lead too?",
      },
      {
        id: "wl-3",
        date: "2026-03-04",
        kind: "meeting_held",
        notes: "45-minute demo with Jun and the compliance lead. They asked for an export format for the audit log.",
      },
    ],
  },

  // Blocked, LEAD_REPLIED: the lead asked a question, and the only touch since is a voicemail.
  // A voicemail does not answer a reply, so a person still owes this lead an answer.
  "lucia.ferreira@marlowbay.example": {
    lead: {
      email: "lucia.ferreira@marlowbay.example",
      name: "Lucia Ferreira",
      title: "Engineering Manager",
      company: "Marlow Bay Software",
      doNotContact: false,
    },
    touches: [
      {
        id: "mb-1",
        date: "2026-03-01",
        kind: "email_sent",
        subject: "Staging environments at Marlow Bay",
        body:
          "Hi Lucia,\n\nYou asked whether Harbor can keep a staging environment that matches production. " +
          "Each environment gets its own settings and its own address.\n\n" +
          "Would that cover what your team needs?\n\n" +
          SIGN_OFF,
      },
      {
        id: "mb-2",
        date: "2026-03-03",
        kind: "email_received",
        subject: "Re: Staging environments at Marlow Bay",
        body: "Mostly. Can staging use a smaller machine size than production to save cost?",
      },
      {
        id: "mb-3",
        date: "2026-03-08",
        kind: "voicemail_left",
        notes: "Rang to answer her question, reached voicemail, asked her to call back.",
      },
    ],
  },

  // Blocked, LEAD_REPLIED: Harbor's email and the lead's reply share a date, and the record is
  // stored reply first. Dates have no time, so the rules read the reply as the later touch.
  "ravi.menon@quaystone.example": {
    lead: {
      email: "ravi.menon@quaystone.example",
      name: "Ravi Menon",
      title: "VP Engineering",
      company: "Quaystone",
      doNotContact: false,
    },
    touches: [
      {
        id: "qy-2",
        date: "2026-03-10",
        kind: "email_received",
        subject: "Re: Build caching at Quaystone",
        body: "Interesting. Does the cache survive a change to the lockfile?",
      },
      {
        id: "qy-1",
        date: "2026-03-10",
        kind: "email_sent",
        subject: "Build caching at Quaystone",
        body:
          "Hi Ravi,\n\nYou asked how long Quaystone's builds would take on Harbor. " +
          "Dependencies are cached between builds, so most builds skip the install step.\n\n" +
          "Would numbers from a project your size help?\n\n" +
          SIGN_OFF,
      },
    ],
  },

  // Blocked, TOO_SOON: the record holds an email dated two days after the fixture date
  // (a data-entry error or a scheduled send). A touch in the future is never "long enough ago".
  "ines.bakker@tidewell.example": {
    lead: {
      email: "ines.bakker@tidewell.example",
      name: "Ines Bakker",
      title: "CTO",
      company: "Tidewell",
      doNotContact: false,
    },
    touches: [
      {
        id: "tw-1",
        date: "2026-03-18",
        kind: "email_sent",
        subject: "Harbor for Tidewell's booking app",
        body:
          "Hi Ines,\n\nYou asked whether Harbor can run a booking app with a nightly import job. " +
          "Scheduled jobs run next to the web app and share its settings.\n\n" +
          "Which part of the move worries you most?\n\n" +
          SIGN_OFF,
      },
    ],
  },
};
