/**
 * When a job is, on a chauffeur's screen.
 *
 * The office reported this one in person: Faz had jobs sitting in the app
 * showing a time and nothing else, and could not tell which day any of them
 * were for. The day's list has no end date on it, so a job three weeks out
 * sits in "still to come" reading "14:30".
 */
import { describe, expect, it, vi, afterEach } from "vitest";
import { isToday, ukWhen } from "@/pages/Driver";

const at = (iso: string) => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(iso));
};

afterEach(() => {
  vi.useRealTimers();
});

describe("when a job is", () => {
  it("leaves today bare, because the date would be noise on every line", () => {
    at("2026-12-30T09:00:00Z");
    expect(ukWhen("2026-12-30T14:30:00Z")).toBe("14:30");
  });

  it("names the day for anything that is not today", () => {
    at("2026-12-30T09:00:00Z");
    expect(ukWhen("2027-01-14T14:30:00Z")).toBe("Thu 14 Jan 14:30");
  });

  it("names the day for tomorrow, not only for far off work", () => {
    at("2026-12-30T09:00:00Z");
    expect(ukWhen("2026-12-31T07:00:00Z")).toBe("Thu 31 Dec 07:00");
  });

  it("names the day for yesterday's job that was never cleared", () => {
    at("2026-12-30T09:00:00Z");
    expect(ukWhen("2026-12-29T22:00:00Z")).toBe("Tue 29 Dec 22:00");
  });

  it("counts the day in London, not wherever the phone is set", () => {
    // Half past eleven at night UTC in summer is already tomorrow in London.
    at("2027-06-30T23:30:00Z");
    expect(isToday("2027-07-01T08:00:00Z")).toBe(true);
    expect(ukWhen("2027-07-01T08:00:00Z")).toBe("09:00");
  });

  it("a late evening job today is still today", () => {
    at("2026-12-30T09:00:00Z");
    expect(isToday("2026-12-30T23:45:00Z")).toBe(true);
  });

  it("says nothing useful about a job with no time, rather than guessing", () => {
    at("2026-12-30T09:00:00Z");
    expect(isToday(null)).toBe(false);
  });
});
