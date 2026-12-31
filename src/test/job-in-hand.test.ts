/**
 * Which job the buttons belong to.
 *
 * The day's list has no end date on it, because a chauffeur is meant to see
 * the week ahead and answer it. But the screen then handed him the earliest
 * unfinished job as the one in hand whatever date it was on, with Waze and
 * every step button live. The office saw a job four days out presented as
 * the job in progress and said what everybody was thinking: one mis-tap and
 * the desk and the passenger are both told a car is on its way, on a
 * Wednesday, for a Sunday.
 *
 * So the day is the boundary, with two deliberate exceptions below.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { inHand, splitJobs } from "@/lib/driverQueue";

const at = (hoursFromNow: number) =>
  new Date(Date.now() + hoursFromNow * 3600 * 1000).toISOString();

const job = (reference: string, driver_status: string | null, collection_at: string | null) => ({
  reference,
  driver_status,
  collection_at,
});

describe("the job in hand", () => {
  it("is today's job", () => {
    expect(inHand(job("A", null, new Date().toISOString()))).toBe(true);
  });

  it("is not a job on a later day", () => {
    expect(inHand(job("A", null, at(24 * 4)))).toBe(false);
  });

  it("stays his once he has started it, even past midnight", () => {
    // A job collected at half eleven at night is still his at one in the
    // morning. Nothing takes the buttons off a man mid-run.
    expect(inHand(job("A", "pob", at(-3)))).toBe(true);
  });

  it("is a job with no collection time, rather than nothing at all", () => {
    // The office is still filling those in. Refusing him the buttons over a
    // blank field would be the worse fault.
    expect(inHand(job("A", null, null))).toBe(true);
  });
});

describe("a chauffeur with nothing on today", () => {
  const sunday = job("SUNDAY", null, at(24 * 4));

  it("is handed no job to work", () => {
    expect(splitJobs([sunday]).current).toBeNull();
  });

  it("can still see it coming", () => {
    expect(splitJobs([sunday]).queue.map((j) => j.reference)).toEqual(["SUNDAY"]);
  });

  it("is handed today's job the moment there is one", () => {
    const today = job("TODAY", null, new Date().toISOString());
    const { current, queue } = splitJobs([today, sunday]);
    expect(current?.reference).toBe("TODAY");
    expect(queue.map((j) => j.reference)).toEqual(["SUNDAY"]);
  });

  it("does not lose a later job behind a finished one", () => {
    const done = job("DONE", "clear", new Date().toISOString());
    const { current, queue, done: finished } = splitJobs([done, sunday]);
    expect(current).toBeNull();
    expect(queue.map((j) => j.reference)).toEqual(["SUNDAY"]);
    expect(finished.map((j) => j.reference)).toEqual(["DONE"]);
  });
});

describe("reading a job that is still to come", () => {
  const screen = readFileSync(resolve(__dirname, "../..", "src/pages/Driver.tsx"), "utf8");
  const panel = (() => {
    const from = screen.indexOf("{reading === j.reference && (");
    expect(from, "the forward job has no detail panel").toBeGreaterThan(-1);
    return screen.slice(from, screen.indexOf("</li>", from));
  })();

  it("opens on a tap, so he can plan around it", () => {
    expect(screen).toContain('aria-expanded={reading === j.reference}');
    expect(panel).toContain("addressLine(j.pickup)");
    expect(panel).toContain("j.vehicle");
  });

  it("carries nothing he can press", () => {
    // This is the whole point of the panel. A job days out must be readable
    // and inert: no route handed to Waze, no step, no note, no answer.
    for (const action of [
      "startDrive",
      "NavigateRow",
      "respond(",
      "addNote",
      "setDestination",
      "bigButtons",
      "stepRail",
      "report(",
    ]) {
      expect(panel, `the forward job panel offers ${action}`).not.toContain(action);
    }
  });

  it("says plainly why there is nothing to press", () => {
    expect(panel).toContain("nothing to press on it yet");
  });

  it("shows only one at a time", () => {
    expect(screen).toContain('setReading((r) => (r === j.reference ? "" : j.reference))');
  });
});
