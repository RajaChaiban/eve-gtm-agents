import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  addDays,
  cueBefore,
  makeDay,
  nextBusinessDay,
  nextOccurrence,
  parseResumeDate,
  startOfNextQuarter,
  toDay,
  weekdayOf,
} from "../agent/lib/dates.ts";

// Wednesday 9 December 2026.
const RECEIVED = "2026-12-09T19:10:00Z";
const resume = (text: string, receivedAt = RECEIVED) => parseResumeDate(text, receivedAt)?.resumeOn ?? null;

describe("day helpers", () => {
  it("toDay takes the UTC calendar day and rejects junk", () => {
    assert.equal(toDay("2026-12-09T23:59:59Z"), "2026-12-09");
    assert.equal(toDay("2026-12-09T23:30:00-05:00"), "2026-12-10");
    assert.throws(() => toDay("soon"));
  });
  it("addDays crosses months and years", () => {
    assert.equal(addDays("2026-12-31", 1), "2027-01-01");
    assert.equal(addDays("2027-03-01", -1), "2027-02-28");
  });
  it("weekdayOf counts from Sunday", () => {
    assert.equal(weekdayOf("2026-12-09"), 3);
    assert.equal(weekdayOf("2027-01-03"), 0);
  });
  it("nextBusinessDay moves only weekends", () => {
    assert.equal(nextBusinessDay("2026-12-11"), "2026-12-11"); // Friday
    assert.equal(nextBusinessDay("2026-12-12"), "2026-12-14"); // Saturday
    assert.equal(nextBusinessDay("2026-12-13"), "2026-12-14"); // Sunday
  });
  it("makeDay refuses dates that do not exist", () => {
    assert.equal(makeDay(2027, 2, 28), "2027-02-28");
    assert.equal(makeDay(2027, 2, 30), null);
    assert.equal(makeDay(2027, 13, 1), null);
    assert.equal(makeDay(2028, 2, 29), "2028-02-29");
  });
  it("nextOccurrence rolls a passed date into next year", () => {
    assert.equal(nextOccurrence(12, 20, "2026-12-09"), "2026-12-20");
    assert.equal(nextOccurrence(12, 9, "2026-12-09"), "2026-12-09");
    assert.equal(nextOccurrence(1, 5, "2026-12-09"), "2027-01-05");
    assert.equal(nextOccurrence(7, 15, "2026-12-09"), "2027-07-15");
    assert.equal(nextOccurrence(2, 30, "2026-12-09"), null);
  });
  it("nextOccurrence treats a date that passed in the last 60 days as past", () => {
    assert.equal(nextOccurrence(12, 5, "2026-12-09"), null);
    assert.equal(nextOccurrence(10, 12, "2026-12-09"), null);
    assert.equal(nextOccurrence(10, 9, "2026-12-09"), "2027-10-09"); // 61 days ago
  });
  it("startOfNextQuarter", () => {
    assert.equal(startOfNextQuarter("2026-12-09"), "2027-01-01");
    assert.equal(startOfNextQuarter("2027-01-01"), "2027-04-01");
    assert.equal(startOfNextQuarter("2027-08-15"), "2027-10-01");
  });
});

describe("cueBefore", () => {
  it("reads the words in front of a date", () => {
    assert.equal(cueBefore("i am back on "), "return");
    assert.equal(cueBefore("returning "), "return");
    assert.equal(cueBefore("out until "), "return");
    assert.equal(cueBefore("away through "), "inclusive_end");
    assert.equal(cueBefore("out from 20 december to "), "inclusive_end");
    assert.equal(cueBefore("out 20 december - "), "inclusive_end");
    assert.equal(cueBefore("try me after the "), "inclusive_end");
    assert.equal(cueBefore("i am out of the office from "), "start");
    assert.equal(cueBefore("i am available again from "), "return");
    assert.equal(cueBefore("our board meets on "), "none");
    assert.equal(cueBefore(""), "none");
  });
});

describe("parseResumeDate", () => {
  it("reads day-month, month-day and ISO dates after a return cue", () => {
    assert.equal(resume("I am back on 5 January."), "2027-01-05");
    assert.equal(resume("Returning January 5th, 2027."), "2027-01-05");
    assert.equal(resume("Back in the office on the 5th of Jan"), "2027-01-05");
    assert.equal(resume("I will return on 2027-01-05."), "2027-01-05");
    assert.equal(resume("Please check back on 15 February."), "2027-02-15");
  });
  it("keeps a date in the current year when it has not passed", () => {
    assert.equal(resume("Back on 18 December."), "2026-12-18");
  });
  it("treats until as the return day and through/to as the last day away", () => {
    assert.equal(resume("Out of office until 6 January."), "2027-01-06");
    assert.equal(resume("On leave through 6 January."), "2027-01-07");
    assert.deepEqual(parseResumeDate("Out from 20 December to 5 January.", RECEIVED), {
      resumeOn: "2027-01-06",
      cue: "inclusive_end",
    });
  });
  it("moves a weekend result to Monday", () => {
    // 3 January 2027 is a Sunday; the day after is Monday the 4th.
    assert.equal(resume("Out from 20 December to 3 January.", "2026-12-21T07:00:00Z"), "2027-01-04");
    // 2 January 2027 is a Saturday.
    assert.equal(resume("Back on 2 January."), "2027-01-04");
  });
  it("prefers an explicit return date over the end of a range", () => {
    assert.equal(resume("Away 22 December - 1 January, back at my desk on 6 January."), "2027-01-06");
  });
  it("reads weekdays only with a cue, as the next such day", () => {
    assert.equal(resume("Travelling this week, back in the office on Monday."), "2026-12-14");
    assert.equal(resume("Out through Friday."), "2026-12-14"); // Saturday, moved to Monday
    assert.equal(resume("Back Wednesday."), "2026-12-16"); // never the day of the reply
    assert.equal(resume("Happy Friday! Not for us."), null);
  });
  it("lets a full date win over the weekday in front of it", () => {
    assert.equal(resume("Back on Monday 11 January."), "2027-01-11");
    assert.equal(resume("Out until Tuesday, January 12."), "2027-01-12");
  });
  it("reads relative phrases without a cue when nothing says the sender is away then", () => {
    assert.equal(resume("Ask me in two weeks."), "2026-12-23");
    assert.equal(resume("We revisit vendors in 3 months."), "2027-03-09");
    assert.equal(resume("Budget opens next quarter."), "2027-01-01");
    assert.equal(resume("Try next month."), "2027-01-01");
    assert.equal(resume("Maybe next week."), "2026-12-14");
    assert.equal(resume("Next year perhaps."), "2027-01-01");
    assert.equal(resume("Reach out in Q2."), "2027-04-01");
    assert.equal(resume("Check back in Q4 2027."), "2027-10-01");
    assert.equal(resume("I am out today, back tomorrow."), "2026-12-10");
  });
  it("does not read the start of an absence as the resume date", () => {
    assert.equal(resume("I am out of the office next week with limited access to email."), null);
    assert.equal(resume("I'll be away tomorrow at an offsite."), null);
    assert.equal(resume("I am on leave next month."), null);
    assert.equal(resume("We renewed our vendor contract in Q1, so not now."), null);
  });
  it("prefers a return-cued date over an earlier uncued relative phrase", () => {
    assert.equal(resume("We have a launch next week so I cannot look now. Check back in March."), "2027-03-01");
    assert.equal(resume("Next quarter maybe, but reach out on 5 January."), "2027-01-05");
  });
  it("treats a yearless date that has just passed as past, not as next year", () => {
    assert.equal(resume("I am out of the office until 5 December."), null);
    assert.equal(resume("I am out until Monday 7 December."), null);
    assert.equal(
      resume("I was back on 1 December but am out again from 24 December through 2 January."),
      "2027-01-04",
    );
  });
  it("reads a month with no day as the start of that month", () => {
    assert.equal(resume("Please check back in February."), "2027-02-01");
    assert.equal(resume("Reach out in May."), "2027-05-03"); // 1 May 2027 is a Saturday
    assert.equal(resume("Out until mid-January."), "2027-01-15");
    assert.equal(resume("On leave through January."), "2027-02-01");
    assert.equal(resume("We may revisit this later."), null);
  });
  it("reads a day of the month with no month", () => {
    assert.equal(resume("Away until the 15th."), "2026-12-15");
    assert.equal(resume("Back on the 31st.", "2026-11-09T10:00:00Z"), "2026-12-31"); // no 31 November
  });
  it("applies the recent-past rule to month-only, quarter and 'the Nth' forms", () => {
    // November and October ended within 60 days: past, not next year's.
    assert.equal(resume("I got back in November, but we're slammed. Try again in the new year."), null);
    assert.equal(resume("I've been back since October. Not now though."), null);
    // The 7th and the 5th of this month have passed: past, not next month's.
    assert.equal(resume("I was off until the 7th."), null);
    assert.equal(resume("Back on the 5th."), null);
    // Q3 ended 30 September, 70 days ago: still read as next year's Q3.
    assert.equal(resume("Check back in Q3."), "2027-07-01");
    // Q3 ended 40 days before 9 November: past.
    assert.equal(resume("We were back in Q3.", "2026-11-09T10:00:00Z"), null);
    // A month that ended more than 60 days ago is still next year's.
    assert.equal(resume("Check back in September."), "2027-09-01");
  });
  it("reads the month or quarter the reply was sent in as under way, not next year's", () => {
    // Read on 9 December: December and Q4 are now. Not a future return date.
    assert.equal(resume("I'm back in December, but it's busy."), null);
    assert.equal(resume("Back in Q4."), null);
    // An end cue still ends on the last day of the month or quarter.
    assert.equal(resume("On leave through December."), "2027-01-01");
    assert.equal(resume("Busy through Q4."), "2027-01-01");
    // Later in the month still counts as a future date.
    assert.equal(resume("Back in late December."), "2026-12-21");
  });
  it("reads a number of years", () => {
    assert.equal(resume("Reach out in 3 years."), "2029-12-10"); // 9 December 2029 is a Sunday
  });
  it("returns null instead of throwing when the received time is not a date", () => {
    assert.equal(parseResumeDate("Back on 5 January.", ""), null);
  });
  it("clamps month arithmetic to the end of a short month", () => {
    assert.equal(resume("in one month", "2027-01-31T10:00:00Z"), "2027-03-01"); // 28 Feb is a Sunday
  });
  it("returns null when no date is tied to coming back", () => {
    assert.equal(resume("I am on parental leave and my mail is not forwarded."), null);
    assert.equal(resume("Our board meets on 14 January."), null);
    assert.equal(resume("I have been out since 1 December."), null);
    assert.equal(resume("Back on 30 February."), null);
    assert.equal(resume(""), null);
  });
  it("ignores a return date that is not after the reply", () => {
    assert.equal(resume("I was back on 2026-12-01."), null);
    assert.equal(resume("Out until 2026-12-09."), null);
  });
});
