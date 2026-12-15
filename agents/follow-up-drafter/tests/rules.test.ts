import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  addDays,
  checkDraft,
  checkEligibility,
  checkStyle,
  firstName,
  countFollowUpsSent,
  findPlaceholders,
  findRepeatedSentences,
  findUnsupportedClaims,
  formatDay,
  isLeadEngagement,
  lastEngagement,
  LIMITS,
  normalizeText,
  parseDay,
  sortTouches,
  splitSentences,
  unansweredEngagement,
  wordCount,
} from "../agent/lib/rules.ts";
import type { Lead, LeadThread, Touch, TouchKind } from "../agent/lib/types.ts";

const TODAY = "2026-03-16";

const lead: Lead = {
  email: "priya.raman@tallgrass.example",
  name: "Priya Raman",
  title: "VP Engineering",
  company: "Tallgrass Software",
  doNotContact: false,
};

let nextId = 0;
function touch(kind: TouchKind, date: string, extra: Partial<Touch> = {}): Touch {
  nextId += 1;
  return { id: `t${nextId}`, date, kind, ...extra };
}

function sent(date: string, body = "Hi Priya, a note from Harbor."): Touch {
  return touch("email_sent", date, { subject: "Your deploys", body });
}

function thread(touches: Touch[], leadOverrides: Partial<Lead> = {}): LeadThread {
  return { lead: { ...lead, ...leadOverrides }, touches };
}

function codes(result: { blockers: { code: string }[] }): string[] {
  return result.blockers.map((blocker) => blocker.code);
}

describe("parseDay / formatDay", () => {
  it("round-trips a real date", () => {
    const day = parseDay("2026-03-16");
    assert.notEqual(day, null);
    assert.equal(formatDay(day!), "2026-03-16");
    assert.equal(parseDay("1970-01-02"), 1);
  });
  it("returns null for anything that is not a real YYYY-MM-DD date", () => {
    for (const bad of ["", "2026-3-16", "16/03/2026", "2026-02-30", "2026-13-01", "2026-03-16T10:00:00Z", "soon"]) {
      assert.equal(parseDay(bad), null, bad);
    }
  });
  it("accepts a leap day only in a leap year", () => {
    assert.notEqual(parseDay("2028-02-29"), null);
    assert.equal(parseDay("2026-02-29"), null);
  });
});

describe("addDays", () => {
  it("adds days across a month end and a year end", () => {
    assert.equal(addDays("2026-02-26", 4), "2026-03-02");
    assert.equal(addDays("2026-12-30", 4), "2027-01-03");
    assert.equal(addDays("2026-03-12", 0), "2026-03-12");
  });
  it("returns null for a bad date", () => {
    assert.equal(addDays("nope", 4), null);
  });
});

describe("isLeadEngagement", () => {
  it("is true only when the lead took part", () => {
    assert.equal(isLeadEngagement("email_received"), true);
    assert.equal(isLeadEngagement("call_held"), true);
    assert.equal(isLeadEngagement("meeting_held"), true);
    assert.equal(isLeadEngagement("email_sent"), false);
    assert.equal(isLeadEngagement("voicemail_left"), false);
  });
});

describe("sortTouches", () => {
  it("sorts oldest first without changing the input", () => {
    const input = [sent("2026-03-10"), sent("2026-03-02"), sent("2026-03-05")];
    const before = input.map((entry) => entry.id);
    assert.deepEqual(
      sortTouches(input).map((entry) => entry.date),
      ["2026-03-02", "2026-03-05", "2026-03-10"],
    );
    assert.deepEqual(
      input.map((entry) => entry.id),
      before,
    );
  });
  it("gives the same result for any input order, with the lead's touch last on a shared day", () => {
    const first = sent("2026-03-10");
    const voicemail = touch("voicemail_left", "2026-03-10");
    const reply = touch("email_received", "2026-03-10");
    const expected = [first, voicemail, reply];
    assert.deepEqual(sortTouches([first, voicemail, reply]), expected);
    assert.deepEqual(sortTouches([reply, voicemail, first]), expected);
    assert.deepEqual(sortTouches([voicemail, reply, first]), expected);
  });
  it("puts entries with a bad date last", () => {
    const bad = sent("unknown");
    const good = sent("2026-03-10");
    assert.deepEqual(sortTouches([bad, good]), [good, bad]);
  });
});

describe("lastEngagement / unansweredEngagement", () => {
  it("finds the lead's latest reply, call or meeting", () => {
    const reply = touch("email_received", "2026-03-03");
    const call = touch("call_held", "2026-03-05");
    assert.equal(lastEngagement([call, sent("2026-03-01"), reply, sent("2026-03-06")]), call);
    assert.equal(lastEngagement([sent("2026-03-01"), touch("voicemail_left", "2026-03-02")]), null);
    assert.equal(lastEngagement([]), null);
  });
  it("is unanswered when no Harbor email follows it", () => {
    for (const kind of ["email_received", "call_held", "meeting_held"] as const) {
      const engagement = touch(kind, "2026-03-09");
      assert.equal(unansweredEngagement([sent("2026-03-02"), engagement]), engagement, kind);
    }
  });
  it("stays unanswered when only a voicemail follows it", () => {
    const reply = touch("email_received", "2026-03-03");
    assert.equal(
      unansweredEngagement([sent("2026-03-01"), reply, touch("voicemail_left", "2026-03-08")]),
      reply,
    );
  });
  it("stays unanswered when Harbor's only later email is on the same day, in either order", () => {
    const email = sent("2026-03-10");
    const reply = touch("email_received", "2026-03-10");
    assert.equal(unansweredEngagement([email, reply]), reply);
    assert.equal(unansweredEngagement([reply, email]), reply);
  });
  it("is answered once Harbor emails on a later day, and null when the lead never engaged", () => {
    assert.equal(unansweredEngagement([touch("email_received", "2026-03-02"), sent("2026-03-03")]), null);
    assert.equal(unansweredEngagement([sent("2026-03-02"), touch("voicemail_left", "2026-03-09")]), null);
    assert.equal(unansweredEngagement([]), null);
  });
});

describe("countFollowUpsSent", () => {
  it("does not count the first email", () => {
    assert.equal(countFollowUpsSent([]), 0);
    assert.equal(countFollowUpsSent([sent("2026-03-10")]), 0);
  });
  it("counts every later email", () => {
    assert.equal(countFollowUpsSent([sent("2026-02-24"), sent("2026-03-03"), sent("2026-03-11")]), 2);
  });
  it("starts again after the lead engages", () => {
    const touches = [
      sent("2026-02-01"),
      sent("2026-02-08"),
      sent("2026-02-15"),
      touch("email_received", "2026-02-16"),
      sent("2026-02-17"),
    ];
    assert.equal(countFollowUpsSent(touches), 0);
    assert.equal(countFollowUpsSent([...touches, sent("2026-02-24")]), 1);
  });
  it("ignores voicemails and does not depend on input order", () => {
    const touches = [sent("2026-03-11"), touch("voicemail_left", "2026-03-05"), sent("2026-02-24")];
    assert.equal(countFollowUpsSent(touches), 1);
  });
  it("counts an email sent on the day of the lead's engagement, since it may have come after it", () => {
    const touches = [touch("email_received", "2026-03-01"), sent("2026-03-01"), sent("2026-03-08")];
    assert.equal(countFollowUpsSent(touches), 1);
    assert.equal(countFollowUpsSent([...touches].reverse()), 1);
  });
  it("is zero when the lead engaged last", () => {
    assert.equal(countFollowUpsSent([sent("2026-03-02"), sent("2026-03-08"), touch("call_held", "2026-03-09")]), 0);
  });
});

describe("checkEligibility", () => {
  it("allows follow-up 1 after one unanswered email and a long enough gap", () => {
    const result = checkEligibility(thread([sent("2026-03-10")]), TODAY);
    assert.equal(result.eligible, true);
    assert.equal(result.followUpNumber, 1);
    assert.equal(result.isFinalFollowUp, false);
    assert.equal(result.followUpsSent, 0);
    assert.equal(result.daysSinceLastTouch, 6);
    assert.deepEqual(result.lastTouch, { date: "2026-03-10", kind: "email_sent" });
    assert.equal(result.earliestDate, "2026-03-14");
    assert.deepEqual(result.blockers, []);
  });

  it("numbers follow-ups 2 and 3 and marks the third as final", () => {
    const two = checkEligibility(thread([sent("2026-03-01"), sent("2026-03-08")]), TODAY);
    assert.equal(two.followUpNumber, 2);
    assert.equal(two.isFinalFollowUp, false);
    const three = checkEligibility(thread([sent("2026-02-24"), sent("2026-03-03"), sent("2026-03-11")]), TODAY);
    assert.equal(three.followUpNumber, 3);
    assert.equal(three.isFinalFollowUp, true);
  });

  it("blocks a fourth follow-up", () => {
    const result = checkEligibility(
      thread([sent("2026-02-02"), sent("2026-02-09"), sent("2026-02-17"), sent("2026-02-26")]),
      TODAY,
    );
    assert.equal(result.eligible, false);
    assert.equal(result.followUpNumber, null);
    assert.equal(result.isFinalFollowUp, false);
    assert.equal(result.followUpsSent, LIMITS.maxFollowUps);
    assert.deepEqual(codes(result), ["MAX_FOLLOW_UPS"]);
  });

  it("applies the gap at its boundary", () => {
    const onBoundary = checkEligibility(thread([sent("2026-03-12")]), TODAY);
    assert.equal(onBoundary.daysSinceLastTouch, LIMITS.minGapDays);
    assert.equal(onBoundary.eligible, true);
    const oneDayShort = checkEligibility(thread([sent("2026-03-13")]), TODAY);
    assert.deepEqual(codes(oneDayShort), ["TOO_SOON"]);
    assert.equal(oneDayShort.earliestDate, "2026-03-17");
    assert.match(oneDayShort.blockers[0]!.message, /2026-03-17/);
  });

  it("measures the gap from the last touch of any kind, not the last email", () => {
    const result = checkEligibility(thread([sent("2026-03-06"), touch("voicemail_left", "2026-03-15")]), TODAY);
    assert.deepEqual(codes(result), ["TOO_SOON"]);
    assert.equal(result.daysSinceLastTouch, 1);
    assert.equal(result.lastTouch?.kind, "voicemail_left");
  });

  it("treats a touch dated after today as too soon", () => {
    const result = checkEligibility(thread([sent("2026-03-20")]), TODAY);
    assert.deepEqual(codes(result), ["TOO_SOON"]);
    assert.equal(result.daysSinceLastTouch, -4);
  });

  it("never allows a do-not-contact lead, and gives the reason on file", () => {
    const result = checkEligibility(
      thread([sent("2026-02-25")], { doNotContact: true, doNotContactReason: "Asked to be removed." }),
      TODAY,
    );
    assert.equal(result.eligible, false);
    assert.deepEqual(codes(result), ["DO_NOT_CONTACT"]);
    assert.match(result.blockers[0]!.message, /Asked to be removed\./);
  });

  it("blocks when the lead replied, held a call or met since the last touch", () => {
    for (const kind of ["email_received", "call_held", "meeting_held"] as const) {
      const result = checkEligibility(thread([sent("2026-03-02"), touch(kind, "2026-03-05")]), TODAY);
      assert.deepEqual(codes(result), ["LEAD_REPLIED"], kind);
      assert.equal(result.followUpNumber, null);
    }
  });

  it("still blocks when a voicemail follows the lead's reply or meeting", () => {
    const afterReply = checkEligibility(
      thread([sent("2026-03-01"), touch("email_received", "2026-03-03"), touch("voicemail_left", "2026-03-08")]),
      TODAY,
    );
    assert.deepEqual(codes(afterReply), ["LEAD_REPLIED"]);
    assert.equal(afterReply.followUpNumber, null);
    const afterMeeting = checkEligibility(
      thread([
        sent("2026-02-23"),
        touch("email_received", "2026-02-26"),
        touch("meeting_held", "2026-03-04"),
        touch("voicemail_left", "2026-03-10"),
      ]),
      TODAY,
    );
    assert.deepEqual(codes(afterMeeting), ["LEAD_REPLIED"]);
  });

  it("blocks when a reply and Harbor's email share a day, whatever order the record gives them", () => {
    const email = sent("2026-03-10");
    const reply = touch("email_received", "2026-03-10");
    const sentFirst = checkEligibility(thread([email, reply]), TODAY);
    const replyFirst = checkEligibility(thread([reply, email]), TODAY);
    assert.deepEqual(codes(sentFirst), ["LEAD_REPLIED"]);
    assert.deepEqual(replyFirst, sentFirst);
    assert.match(sentFirst.blockers[0]!.message, /same day/);
  });

  it("blocks a record whose do-not-contact flag is not true or false", () => {
    for (const flag of [undefined, null, "no", 0]) {
      const result = checkEligibility(thread([sent("2026-03-10")], { doNotContact: flag as unknown as boolean }), TODAY);
      assert.equal(result.eligible, false, String(flag));
      assert.deepEqual(codes(result), ["BAD_RECORD"], String(flag));
    }
  });

  it("does not add TOO_SOON on top of LEAD_REPLIED", () => {
    const result = checkEligibility(thread([sent("2026-03-10"), touch("email_received", "2026-03-15")]), TODAY);
    assert.deepEqual(codes(result), ["LEAD_REPLIED"]);
  });

  it("allows a follow-up once Harbor has answered the reply and the lead went quiet again", () => {
    const result = checkEligibility(
      thread([
        sent("2026-02-16"),
        touch("email_received", "2026-02-18"),
        touch("call_held", "2026-02-19"),
        sent("2026-02-20"),
      ]),
      TODAY,
    );
    assert.equal(result.eligible, true);
    assert.equal(result.followUpNumber, 1);
  });

  it("blocks a lead Harbor has never emailed", () => {
    assert.deepEqual(codes(checkEligibility(thread([]), TODAY)), ["NO_EARLIER_OUTREACH"]);
    const voicemailOnly = checkEligibility(thread([touch("voicemail_left", "2026-03-01")]), TODAY);
    assert.deepEqual(codes(voicemailOnly), ["NO_EARLIER_OUTREACH"]);
    const empty = checkEligibility(thread([]), TODAY);
    assert.equal(empty.lastTouch, null);
    assert.equal(empty.daysSinceLastTouch, null);
    assert.equal(empty.earliestDate, null);
  });

  it("reports every blocker that applies", () => {
    const result = checkEligibility(
      thread([sent("2026-03-03"), touch("email_received", "2026-03-05")], { doNotContact: true }),
      TODAY,
    );
    assert.deepEqual(codes(result), ["DO_NOT_CONTACT", "LEAD_REPLIED"]);
    const tooSoonAndMax = checkEligibility(
      thread([sent("2026-02-20"), sent("2026-02-27"), sent("2026-03-06"), sent("2026-03-14")]),
      TODAY,
    );
    assert.deepEqual(codes(tooSoonAndMax), ["TOO_SOON", "MAX_FOLLOW_UPS"]);
  });

  it("blocks a thread with an unreadable date and names the entry", () => {
    const bad = touch("email_sent", "last Tuesday");
    const result = checkEligibility(thread([sent("2026-03-01"), bad]), TODAY);
    assert.equal(result.eligible, false);
    assert.deepEqual(codes(result), ["BAD_RECORD"]);
    assert.ok(result.blockers[0]!.message.includes(bad.id));
  });

  it("blocks a thread with a touch kind the rules do not know, and names the entry", () => {
    const odd = touch("sms_received" as TouchKind, "2026-03-05");
    const result = checkEligibility(thread([sent("2026-03-01"), odd]), TODAY);
    assert.equal(result.eligible, false);
    assert.equal(result.followUpNumber, null);
    assert.deepEqual(codes(result), ["BAD_RECORD"]);
    assert.ok(result.blockers[0]!.message.includes(odd.id));
    assert.match(result.blockers[0]!.message, /sms_received/);
  });

  it("throws when today is not a date, because that is a caller bug", () => {
    assert.throws(() => checkEligibility(thread([sent("2026-03-10")]), "today"), RangeError);
  });

  it("does not depend on the order of the touches", () => {
    const touches = [sent("2026-02-24"), sent("2026-03-03"), sent("2026-03-11")];
    assert.deepEqual(
      checkEligibility(thread([...touches].reverse()), TODAY),
      checkEligibility(thread(touches), TODAY),
    );
  });
});

describe("wordCount / normalizeText / splitSentences", () => {
  it("counts words separated by any whitespace", () => {
    assert.equal(wordCount(""), 0);
    assert.equal(wordCount("   \n "), 0);
    assert.equal(wordCount("Hi Priya,\n\nOne  more\tthing."), 5);
    assert.equal(wordCount("Harbor's builds don't wait."), 4);
  });
  it("counts words joined by punctuation or invisible characters one by one", () => {
    const words = Array.from({ length: 500 }, (_, index) => `word${index}`);
    for (const joiner of [",", ";", "/", ".", "-", "'", "\u200b", "\u00a0"]) {
      assert.ok(wordCount(words.join(joiner)) >= 500, JSON.stringify(joiner));
    }
  });
  it("normalizes case, punctuation and spacing", () => {
    assert.equal(normalizeText("  Harbor's   builds -- ship FAST!  "), "harbor s builds ship fast");
  });
  it("splits on sentence ends and line breaks", () => {
    assert.deepEqual(splitSentences("Hi Priya,\n\nOne thing. Another thing? Yes!\nThe Harbor team"), [
      "Hi Priya,",
      "One thing.",
      "Another thing?",
      "Yes!",
      "The Harbor team",
    ]);
    assert.deepEqual(splitSentences("  \n "), []);
  });
});

describe("findUnsupportedClaims", () => {
  const emailOnly = [sent("2026-03-10")];
  const claimNeeds = (text: string, touches: Touch[]) =>
    findUnsupportedClaims(text, touches).map((claim) => claim.needs);

  it("flags phrases about a conversation when no call or meeting is on record", () => {
    const phrases = [
      "Following up on our call last week.",
      "As a reminder from our recent conversation, the limit is six hours.",
      "After the demo I wanted to send this.",
      "It was great speaking with you.",
      "Thanks for the call on Tuesday.",
      "Thank you again for the quick chat.",
      "Thank you for taking the time to meet.",
      "Per our\nconversation, here is the link.",
    ];
    for (const phrase of phrases) assert.deepEqual(claimNeeds(phrase, emailOnly), ["conversation"], phrase);
  });

  it("flags the usual wordings that need no leading preposition", () => {
    const missed: [string, string][] = [
      ["I enjoyed our call last week.", "conversation"],
      ["We spoke last week about your deploys.", "conversation"],
      ["It was great to speak with you on Tuesday.", "conversation"],
      ["Our call last week was useful.", "conversation"],
      ["The great call we had last week stuck with me.", "conversation"],
      ["Thanks for your time on the phone.", "conversation"],
      ["I left a message on your office line.", "voicemail"],
      ["Following my voicemail yesterday.", "voicemail"],
      ["I have booked us a meeting for Thursday at 2pm.", "scheduled_meeting"],
      ["Our meeting is confirmed for Friday.", "scheduled_meeting"],
      ["See you at Thursday's demo.", "scheduled_meeting"],
      ["You agreed to a pilot.", "lead_engagement"],
    ];
    for (const [text, needs] of missed) assert.deepEqual(claimNeeds(text, emailOnly), [needs], text);
  });

  it("flags the common follow-up openers that claim a talk", () => {
    const openers = [
      "Following up on our discussion last week.",
      "As per our discussion, here is the doc.",
      "After speaking with you, I checked the docs.",
      "Thanks for chatting with me yesterday.",
      "Great connecting last week.",
      "Great catching up on Tuesday.",
      "Since we connected on Monday, I looked into exports.",
      "Thanks for hopping on a call.",
      "Hope you enjoyed the demo.",
      "Glad we got to talk.",
      "Thanks again for the catch-up.",
      "After speaking with you last week, would a pilot make sense?",
    ];
    for (const text of openers) assert.deepEqual(claimNeeds(text, emailOnly), ["conversation"], text);
  });

  it("does not flag 'we connected' about a repository, or the offer of a discussion", () => {
    for (const text of [
      "Once we connected your repository, builds started on each push.",
      "Would a short discussion next week help?",
      "Happy to catch up by email if that is easier.",
    ]) {
      assert.deepEqual(findUnsupportedClaims(text, emailOnly), [], text);
    }
  });

  it("misses wording outside its phrase list (the README lists these as known gaps)", () => {
    for (const text of ["Good to hear your voice the other day.", "Picking up the thread from Tuesday."]) {
      assert.deepEqual(findUnsupportedClaims(text, emailOnly), [], text);
    }
  });

  it("reports both claims in 'when we spoke, you mentioned'", () => {
    assert.deepEqual(claimNeeds("When we spoke, you mentioned exports.", emailOnly), ["conversation", "lead_engagement"]);
  });

  it("is not fooled by an invisible character inside a phrase", () => {
    assert.deepEqual(claimNeeds("I enjoyed our\u200b call last week.", emailOnly), ["conversation"]);
  });

  it("allows the same phrases when a call or meeting was held", () => {
    const withCall = [...emailOnly, touch("call_held", "2026-03-11")];
    const withMeeting = [...emailOnly, touch("meeting_held", "2026-03-11")];
    assert.deepEqual(findUnsupportedClaims("Following up on our call last week.", withCall), []);
    assert.deepEqual(findUnsupportedClaims("When we spoke, you mentioned exports.", withMeeting), []);
  });

  it("does not accept a voicemail or an email reply as a conversation", () => {
    const touches = [...emailOnly, touch("voicemail_left", "2026-03-11"), touch("email_received", "2026-03-12")];
    assert.deepEqual(claimNeeds("Thanks for the call on Tuesday.", touches), ["conversation"]);
  });

  it("flags 'as discussed' unless the lead has engaged in some way", () => {
    assert.deepEqual(claimNeeds("As discussed, here are the limits.", emailOnly), ["lead_engagement"]);
    assert.deepEqual(claimNeeds("As we agreed, I am sending the details.", emailOnly), ["lead_engagement"]);
    const withReply = [...emailOnly, touch("email_received", "2026-03-11")];
    assert.deepEqual(findUnsupportedClaims("As discussed, here are the limits.", withReply), []);
  });

  it("flags a voicemail unless one is on record; a held call is not a voicemail", () => {
    const withCall = [...emailOnly, touch("call_held", "2026-03-11")];
    assert.deepEqual(claimNeeds("I left you a voicemail yesterday.", emailOnly), ["voicemail"]);
    assert.deepEqual(claimNeeds("I left you a voicemail yesterday.", withCall), ["voicemail"]);
    assert.deepEqual(findUnsupportedClaims("I tried calling your office.", withCall), []);
  });

  it("flags phone attempts unless a voicemail or call is on record", () => {
    assert.deepEqual(claimNeeds("I tried calling your office.", emailOnly), ["phone_attempt"]);
    const withVoicemail = [...emailOnly, touch("voicemail_left", "2026-03-11")];
    assert.deepEqual(findUnsupportedClaims("I left you a voicemail yesterday.", withVoicemail), []);
  });

  it("always flags a scheduled call or meeting, whatever the record holds", () => {
    const full = [...emailOnly, touch("call_held", "2026-03-11"), touch("meeting_held", "2026-03-12")];
    assert.deepEqual(claimNeeds("Looking forward to our call on Thursday.", full), ["scheduled_meeting"]);
    assert.deepEqual(claimNeeds("Ahead of our scheduled demo, one note.", full), ["scheduled_meeting"]);
  });

  it("does not flag an offer of a future call or ordinary wording", () => {
    const fine = [
      "Would a 20-minute call next week suit you?",
      "Happy to set up a call or a demo if that helps.",
      "You asked whether Harbor can replace your deploy scripts.",
      "A meeting is not needed; a reply by email is fine.",
      "Reply to this email and I will pick it up.",
      "Happy to show how that is set up if it helps.",
      "I can set up a call with our team if you would like one.",
      "Would a short demo of that screen help?",
    ];
    for (const text of fine) assert.deepEqual(findUnsupportedClaims(text, emailOnly), [], text);
  });

  it("reports each distinct phrase once, with the phrase in the message", () => {
    const claims = findUnsupportedClaims("After our call I wrote. After our call I waited.", emailOnly);
    assert.equal(claims.length, 1);
    assert.equal(claims[0]!.phrase, "After our call");
    assert.match(claims[0]!.message, /After our call/);
  });
});

describe("findRepeatedSentences", () => {
  const earlier = [
    sent("2026-03-10", "Hi Priya,\n\nHarbor builds and ships each change on its own. Would a call suit you?\n\nThe Harbor team"),
    touch("email_received", "2026-03-11", { body: "We run twelve services on our own servers today." }),
  ];

  it("finds a long sentence copied from an earlier Harbor email, ignoring case and punctuation", () => {
    const body = "Hi Priya,\n\nharbor builds and ships each change on its own!\n\nThe Harbor team";
    assert.deepEqual(findRepeatedSentences(body, earlier), ["harbor builds and ships each change on its own!"]);
  });
  it("ignores short repeats such as the greeting and the sign-off", () => {
    assert.deepEqual(findRepeatedSentences("Hi Priya,\n\nWould a call suit you?\n\nThe Harbor team", earlier), []);
  });
  it("does not count the lead's own words as repetition", () => {
    assert.deepEqual(findRepeatedSentences("We run twelve services on our own servers today.", earlier), []);
  });
  it("returns nothing for new sentences or an empty thread", () => {
    assert.deepEqual(findRepeatedSentences("Each pull request gets its own live URL for reviewers.", earlier), []);
    assert.deepEqual(findRepeatedSentences("Harbor builds and ships each change on its own.", []), []);
  });
});

describe("findPlaceholders", () => {
  it("finds unfilled template slots", () => {
    assert.deepEqual(findPlaceholders("Hi [First Name], about {{company}} and <topic>."), [
      "[First Name]",
      "{{company}}",
      "<topic>",
    ]);
  });
  it("finds none in ordinary text, comparisons, links or numbered references", () => {
    const fine = [
      "Hi Priya, builds take under 5 minutes (per branch).",
      "p95 < 2s and p99 > 1s on the same project.",
      "The guide is at <https://harbor.example/docs>.",
      "Write to <team@harbor.example> if that is easier.",
      "Rollbacks are described in the docs [1].",
    ];
    for (const text of fine) assert.deepEqual(findPlaceholders(text), [], text);
  });
});

describe("checkDraft", () => {
  const touches = [sent("2026-03-10", "Hi Priya,\n\nHarbor builds and ships each change on its own.\n\nThe Harbor team")];
  const good = {
    subject: "Re: Your 40-minute deploys",
    body: "Hi Priya,\n\nOne thing I left out: each pull request gets its own live URL.\n\nThe Harbor team",
  };
  const context = { leadName: lead.name, isFinalFollowUp: false };
  // The limit and claim tests below replace the whole body, so they leave out the
  // opener and sign-off codes; checkStyle has its own tests.
  const styleCodes = new Set(["OPENER", "FILLER_OPENER", "SIGN_OFF", "FINAL_ASKS", "FINAL_NOT_LAST", "FINAL_GUILT"]);
  const problemCodes = (draft: { subject: string; body: string }) =>
    checkDraft(draft, touches, context)
      .problems.map((problem) => problem.code)
      .filter((code) => !styleCodes.has(code));

  it("accepts a short, new, honest draft and reports its word count", () => {
    const result = checkDraft(good, touches, context);
    assert.equal(result.ok, true);
    assert.deepEqual(result.problems, []);
    assert.equal(result.wordCount, wordCount(good.body));
  });

  it("requires a subject", () => {
    assert.deepEqual(problemCodes({ ...good, subject: "" }), ["NO_SUBJECT"]);
    assert.deepEqual(problemCodes({ ...good, subject: "   " }), ["NO_SUBJECT"]);
  });

  it("limits the subject length at its boundary", () => {
    assert.deepEqual(problemCodes({ ...good, subject: "s".repeat(LIMITS.maxSubjectChars) }), []);
    assert.deepEqual(problemCodes({ ...good, subject: "s".repeat(LIMITS.maxSubjectChars + 1) }), ["SUBJECT_TOO_LONG"]);
  });

  it("rejects a line break or control character inside the subject", () => {
    assert.deepEqual(problemCodes({ ...good, subject: "Re: x\nBcc: other@evil.example" }), ["SUBJECT_NOT_ONE_LINE"]);
    assert.deepEqual(problemCodes({ ...good, subject: "Re: x\r\nTo: a@b.example" }), ["SUBJECT_NOT_ONE_LINE"]);
    assert.deepEqual(problemCodes({ ...good, subject: "Re: x\u2028y" }), ["SUBJECT_NOT_ONE_LINE"]);
    assert.deepEqual(problemCodes({ ...good, subject: "Re: x\u0000y" }), ["SUBJECT_NOT_ONE_LINE"]);
  });

  it("limits the body by characters as well as words", () => {
    assert.deepEqual(problemCodes({ ...good, body: "a".repeat(LIMITS.maxBodyChars) }), []);
    assert.deepEqual(problemCodes({ ...good, body: "a".repeat(LIMITS.maxBodyChars + 1) }), ["BODY_TOO_LONG"]);
    const commaJoined = Array.from({ length: LIMITS.maxBodyWords + 1 }, () => "ab").join(",");
    assert.deepEqual(problemCodes({ ...good, body: commaJoined }), ["BODY_TOO_LONG"]);
  });

  it("requires a body", () => {
    assert.deepEqual(problemCodes({ ...good, body: " \n " }), ["EMPTY_BODY"]);
  });

  it("limits the body length at its boundary", () => {
    const words = (count: number) => Array.from({ length: count }, (_, index) => `word${index}`).join(" ");
    assert.deepEqual(problemCodes({ ...good, body: words(LIMITS.maxBodyWords) }), []);
    assert.deepEqual(problemCodes({ ...good, body: words(LIMITS.maxBodyWords + 1) }), ["BODY_TOO_LONG"]);
  });

  it("rejects an invented call, in the body or in the subject", () => {
    assert.deepEqual(problemCodes({ ...good, body: `${good.body}\nThanks for the call last week.` }), [
      "UNSUPPORTED_CLAIM",
    ]);
    assert.deepEqual(problemCodes({ ...good, subject: "Following our call" }), ["UNSUPPORTED_CLAIM"]);
  });

  it("accepts a mention of a call that is on record", () => {
    const withCall = [...touches, touch("call_held", "2026-03-11")];
    const draft = { ...good, body: good.body.replace("\n\nThe Harbor team", "\nThanks for the call last week.\n\nThe Harbor team") };
    assert.equal(checkDraft(draft, withCall, context).ok, true);
  });

  it("rejects a copied sentence and an unfilled placeholder", () => {
    assert.deepEqual(problemCodes({ ...good, body: "Harbor builds and ships each change on its own." }), [
      "REPEATED_SENTENCE",
    ]);
    assert.deepEqual(problemCodes({ ...good, body: "Hi [Name], one new point for you." }), ["PLACEHOLDER"]);
  });

  it("reports every problem at once", () => {
    const result = checkDraft({ subject: "", body: "" }, touches, context);
    assert.equal(result.ok, false);
    assert.equal(result.wordCount, 0);
    assert.deepEqual(
      result.problems.map((problem) => problem.code),
      ["NO_SUBJECT", "EMPTY_BODY"],
    );
  });

  it("applies the opener, sign-off and final-note rules as well", () => {
    const codes = (body: string, isFinalFollowUp = false) =>
      checkDraft({ ...good, body }, touches, { leadName: lead.name, isFinalFollowUp }).problems.map((p) => p.code);
    assert.deepEqual(codes("Hello,\n\nOne thing I left out: each pull request gets its own live URL.\n\nSam"), [
      "OPENER",
      "SIGN_OFF",
    ]);
    assert.deepEqual(codes(good.body, true), ["FINAL_NOT_LAST"]);
  });
});

describe("checkStyle", () => {
  const priya = { leadName: "Priya Raman", isFinalFollowUp: false };
  const final = { leadName: "Priya Raman", isFinalFollowUp: true };
  const codes = (body: string, context = priya) => checkStyle(body, context).map((problem) => problem.code);
  const middle = "One thing I left out: each pull request gets its own live URL.";

  it("takes the first word of the lead's name", () => {
    assert.equal(firstName("Priya Raman"), "Priya");
    assert.equal(firstName("  Zoë  "), "Zoë");
    assert.equal(firstName(""), "");
  });

  it("accepts a greeting by first name and the team sign-off", () => {
    for (const body of [
      `Hi Priya,\n\n${middle}\n\nThe Harbor team`,
      `Priya,\n${middle}\nThe Harbor team.`,
      `Hello priya -\n\n${middle}\n\nthe harbor team\n`,
      `\u200bHi Priya,\n\n${middle}\n\nThe Harbor\u200b team`,
    ]) {
      assert.deepEqual(codes(body), [], body);
    }
  });

  it("requires the first name on the first line, as a whole word", () => {
    assert.deepEqual(codes(`Hi there,\n\n${middle}\n\nThe Harbor team`), ["OPENER"]);
    assert.deepEqual(codes(`Hi,\n\nPriya, ${middle}\n\nThe Harbor team`), ["OPENER"]);
    assert.deepEqual(codes(`Hi Priyanka,\n\n${middle}\n\nThe Harbor team`), ["OPENER"]);
    assert.match(checkStyle(`Hey,\n${middle}\nThe Harbor team`, priya)[0]!.message, /Hi Priya,/);
  });

  it('requires "Hi there" when the record has no name', () => {
    const nameless = { leadName: " ", isFinalFollowUp: false };
    assert.deepEqual(codes(`Hi there,\n\n${middle}\n\nThe Harbor team`, nameless), []);
    assert.deepEqual(codes(`Hi Priya,\n\n${middle}\n\nThe Harbor team`, nameless), ["OPENER"]);
    assert.match(checkStyle(`Hello,\n${middle}\nThe Harbor team`, nameless)[0]!.message, /Hi there/);
  });

  it("rejects the filler openers anywhere in the body", () => {
    for (const filler of ["Just checking in on this.", "Bumping this to the top of your inbox.", "Circling back on deploys."]) {
      assert.deepEqual(codes(`Hi Priya,\n\n${filler} ${middle}\n\nThe Harbor team`), ["FILLER_OPENER"], filler);
    }
  });

  it('requires a last line that is only "The Harbor team"', () => {
    for (const ending of ["Best,\nSam", "The Harbor team, Sam", "Sam from The Harbor team", "Cheers"]) {
      assert.deepEqual(codes(`Hi Priya,\n\n${middle}\n\n${ending}`), ["SIGN_OFF"], ending);
    }
    assert.deepEqual(codes(`Hi Priya, ${middle} The Harbor team`), ["SIGN_OFF"]);
    assert.deepEqual(codes("The Harbor team"), ["OPENER", "SIGN_OFF"]);
  });

  it("says nothing about an empty body, which checkDraft reports as EMPTY_BODY", () => {
    assert.deepEqual(codes(" \n "), []);
  });

  it("asks a final follow-up to say it is the last note, ask nothing and carry no guilt", () => {
    const ok = "Hi Priya,\n\nThis is my last note on deploys. If it comes back up, the door is open.\n\nThe Harbor team";
    assert.deepEqual(codes(ok, final), []);
    assert.deepEqual(codes(ok.replace("last", "only"), final), ["FINAL_NOT_LAST"]);
    assert.deepEqual(codes(ok.replace("open.", "open. Would that work\uff1f"), final), ["FINAL_ASKS"]);
    assert.deepEqual(codes(ok.replace("open.", "open?"), final), ["FINAL_ASKS"]);
    for (const guilt of [
      "I have tried several times to reach you.",
      "We've tried three times now.",
      "I haven't heard back from you.",
      "You never replied to my emails.",
    ]) {
      assert.deepEqual(codes(ok.replace("If it comes", `${guilt} If it comes`), final), ["FINAL_GUILT"], guilt);
    }
  });

  it("allows a question and no 'last' before the final follow-up", () => {
    assert.deepEqual(codes(`Hi Priya,\n\n${middle} Would a preview link help?\n\nThe Harbor team`), []);
  });
});
