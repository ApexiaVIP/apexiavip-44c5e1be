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

  /*
   * Faz accepted Sunday's job on the Wednesday, which is exactly what the
   * accept button is for, and it put the job straight back in his hands with
   * every step button live: the one thing the day boundary was built to stop.
   * Saying yes to work is not starting it.
   */
  it("is not a later job just because he has accepted it", () => {
    expect(inHand(job("A", "accepted", at(24 * 4)))).toBe(false);
  });

  it("is not a later job he has been sent but not answered", () => {
    expect(inHand(job("A", "sent", at(24 * 4)))).toBe(false);
  });

  it("is still today's job once he has accepted it", () => {
    expect(inHand(job("A", "accepted", new Date().toISOString()))).toBe(true);
  });

  it("stays his mid-run at every step, not only on board", () => {
    for (const step of ["en_route", "arrived", "pob", "waiting"]) {
      expect(inHand(job("A", step, at(-3)))).toBe(true);
    }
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

/*
 * The same rule on the server.
 *
 * The screen has refused a future job since 31 December, but every chauffeur
 * on an iPhone is running the build from the night before and still sees the
 * buttons. A guard that lives only in the app protects nobody who has not
 * updated, which on iOS is everybody until Apple approves the next release.
 */
describe("the day rule on the server", () => {
  const fn = readFileSync(
    resolve(__dirname, "../../supabase/functions/driver/index.ts"),
    "utf8",
  );
  const progress = fn.slice(fn.indexOf('if (action === "progress")'));

  it("knows what day the job is on", () => {
    expect(progress).toContain("driver_status");
    expect(progress.slice(0, 2000)).toContain("collection_at");
  });

  it("turns away a job that is not on its day", () => {
    expect(progress).toContain("!started && !onItsDay");
    expect(progress).toContain("Nothing has been sent to the office");
  });

  it("judges the day in London, not wherever the server is", () => {
    expect(progress).toContain('timeZone: "Europe/London"');
  });

  it("still lets a job under way run past midnight", () => {
    expect(progress).toContain('["en_route", "arrived", "pob", "waiting"]');
  });

  it("counts a job with no collection time as today", () => {
    expect(progress).toContain("!job.collection_at");
  });

  it("refuses before it writes anything", () => {
    expect(progress.indexOf("!started && !onItsDay"))
      .toBeLessThan(progress.indexOf("driver_status: kind"));
  });
});
