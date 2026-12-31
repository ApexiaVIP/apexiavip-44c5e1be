// @vitest-environment node
import { describe, expect, it } from "vitest";
import { byDay, withinSpan } from "../lib/driverQueue";

/**
 * How far ahead a chauffeur is looking.
 *
 * Faz asked on 31 December for the same today, this week and this month the
 * office has. The parts worth proving are the edges: a Saturday evening, the
 * hour the clocks go forward, and a job the office has not put a time on yet.
 */

const job = (reference: string, collection_at: string | null) => ({
  reference,
  driver_status: null,
  collection_at,
});

describe("which jobs fall in the span", () => {
  it("counts whole days from today, not to the end of the calendar week", () => {
    // Saturday evening. A chauffeur asking "this week" means the next seven
    // days, not the four hours left of this one.
    const saturdayNight = new Date("2027-01-02T21:00:00Z");
    expect(withinSpan("2027-01-07T09:00:00Z", "week", saturdayNight)).toBe(true);
    expect(withinSpan("2027-01-10T09:00:00Z", "week", saturdayNight)).toBe(false);
    expect(withinSpan("2027-01-10T09:00:00Z", "month", saturdayNight)).toBe(true);
  });

  it("keeps today in whatever the span", () => {
    const now = new Date("2027-01-02T21:00:00Z");
    expect(withinSpan("2027-01-02T23:30:00Z", "week", now)).toBe(true);
    expect(withinSpan("2027-01-02T06:00:00Z", "month", now)).toBe(true);
  });

  it("never hides a job the office has not timed yet", () => {
    const now = new Date("2027-01-02T21:00:00Z");
    // Ten of these were on the books at the turn of the year, showing as
    // midnight. Hiding one behind a date it does not have is how it is missed.
    expect(withinSpan(null, "week", now)).toBe(true);
    expect(withinSpan(undefined, "month", now)).toBe(true);
  });

  it("shows everything when nothing is being narrowed", () => {
    const now = new Date("2027-01-02T21:00:00Z");
    expect(withinSpan("2029-01-02T09:00:00Z", "all", now)).toBe(true);
  });

  it("judges the day in London, not wherever the phone thinks it is", () => {
    // Half past midnight London on 3 January is still 3 January, and in
    // British Summer Time a job at 23:30 UTC is already the next day.
    const now = new Date("2027-01-02T21:00:00Z");
    expect(withinSpan("2027-01-03T00:30:00Z", "week", now)).toBe(true);

    const summerEvening = new Date("2027-06-10T22:00:00Z");
    // 23:30 UTC is 00:30 on the 11th in London, so a week from the 10th holds
    // it and a job on the 18th does not.
    expect(withinSpan("2027-06-10T23:30:00Z", "week", summerEvening)).toBe(true);
    expect(withinSpan("2027-06-18T08:00:00Z", "week", summerEvening)).toBe(false);
  });
});

describe("gathering them under their day", () => {
  it("puts a day's jobs together, in date order", () => {
    const now = new Date("2027-01-02T09:00:00Z");
    const days = byDay(
      [
        job("APX-3", "2027-01-05T09:00:00Z"),
        job("APX-1", "2027-01-03T07:00:00Z"),
        job("APX-2", "2027-01-03T19:00:00Z"),
      ],
      now,
    );
    expect(days.map(([day]) => day)).toEqual(["2027-01-03", "2027-01-05"]);
    expect(days[0][1].map((j) => j.reference)).toEqual(["APX-1", "APX-2"]);
  });

  it("leaves an untimed job at the end rather than at an imagined date", () => {
    const now = new Date("2027-01-02T09:00:00Z");
    const days = byDay([job("APX-9", null), job("APX-1", "2027-01-03T07:00:00Z")], now);
    expect(days.map(([day]) => day)).toEqual(["2027-01-03", "no-date"]);
  });

  it("groups by the London day and not by the UTC one", () => {
    const now = new Date("2027-06-10T09:00:00Z");
    // 23:30 UTC on the 10th is 00:30 on the 11th in London, so these two are
    // different days to a chauffeur even though they are an hour apart.
    const days = byDay(
      [job("APX-1", "2027-06-10T22:30:00Z"), job("APX-2", "2027-06-10T23:30:00Z")],
      now,
    );
    expect(days.map(([day]) => day)).toEqual(["2027-06-10", "2027-06-11"]);
  });
});
