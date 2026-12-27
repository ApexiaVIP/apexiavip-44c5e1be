/**
 * Nobody turned up.
 *
 * A job that was never going to run used to have nowhere to go. It sat at the
 * top of a chauffeur's screen as the one job in hand, which meant the rest of
 * their day sat behind it, and the only way off it was to pretend it had been
 * worked. Faz asked for the button on 26 December after exactly that happened
 * to him with an 11:50 collection.
 *
 * The rule these tests hold to: a no show is a different thing to tell the
 * office than a clear, and the same thing to the phone.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { isFinished, splitJobs, FINISHED, NO_SHOW } from "@/lib/driverQueue";
import {
  DRIVER_STATUS_AS_DISPATCH,
  isFinalStatus,
  onTheRoad,
  stillRunning,
} from "@/lib/bookingLive";
import { displayStatus } from "@/pages/Bookings";

const job = (reference: string, driver_status: string | null) => ({ reference, driver_status });

describe("a job nobody turned up for", () => {
  it("counts as finished, the same as a cleared one", () => {
    expect(isFinished(NO_SHOW)).toBe(true);
    expect(isFinished(FINISHED)).toBe(true);
  });

  it("leaves a live job alone", () => {
    expect(isFinished(null)).toBe(false);
    expect(isFinished("en_route")).toBe(false);
    expect(isFinished("arrived")).toBe(false);
    expect(isFinished("pob")).toBe(false);
    expect(isFinished("waiting")).toBe(false);
  });

  it("comes off the screen and hands the next job over", () => {
    const { current, done } = splitJobs([job("A", "no_show"), job("B", null)]);
    expect(current?.reference).toBe("B");
    expect(done.map((j) => j.reference)).toEqual(["A"]);
  });

  it("no longer blocks the whole day behind it", () => {
    // This is the bug as it was reported: the dead job held the queue
    const stuck = splitJobs([job("A", null), job("B", null)]);
    expect(stuck.current?.reference).toBe("A");
    const after = splitJobs([job("A", "no_show"), job("B", null)]);
    expect(after.current?.reference).toBe("B");
  });
});

describe("the chauffeur's screen", () => {
  const screen = readFileSync(
    resolve(__dirname, "../..", "src/pages/Driver.tsx"),
    "utf8"
  );

  it("offers the button before anybody is in the car, at every stage", () => {
    for (const stage of [
      'status === null) return withNoShow(',
      'status === "en_route") return withNoShow(',
      'status === "arrived") return withNoShow(',
    ]) {
      expect(screen).toContain(stage);
    }
  });

  it("never offers it once the passenger is aboard", () => {
    const aboard = screen.slice(screen.indexOf('status === "waiting"'));
    expect(aboard.slice(0, 600)).not.toContain("withNoShow");
  });

  it("asks why, and lets the reason be typed", () => {
    expect(screen).toContain("Nobody turned up?");
    expect(screen).toContain("setNoShowWhy");
  });

  it("sends what was typed rather than dropping it", () => {
    const send = screen.slice(screen.indexOf("const confirmNoShow"));
    expect(send.slice(0, 700)).toContain('kind: "no_show"');
    expect(send.slice(0, 700)).toContain("note: noShowWhy.trim()");
  });
});

describe("the server", () => {
  const fn = readFileSync(
    resolve(__dirname, "../..", "supabase/functions/driver/index.ts"),
    "utf8"
  );

  it("accepts the step", () => {
    expect(fn).toContain('"clear", "no_show"');
  });

  it("stops reporting where the car is once it is over", () => {
    expect(fn).not.toContain('.neq("driver_status", "clear")');
    expect((fn.match(/\.not\("driver_status", "in", "\(clear,no_show\)"\)/g) ?? []).length).toBe(2);
  });

  it("tells the office at once", () => {
    const branch = fn.slice(fn.indexOf('if (kind === "no_show")'));
    expect(branch.slice(0, 500)).toContain("reportNoShow(admin");
  });

  it("never texts the passenger that they did not turn up", () => {
    // A late passenger on their way would get it, and the one who really
    // stood the car up is not who we need to reach
    const moment = fn.slice(fn.indexOf("const moment = kind ==="));
    expect(moment.slice(0, 200)).not.toContain("no_show");
  });

  it("lets a mis-tap be taken back inside the window", () => {
    const undo = fn.slice(fn.indexOf('if (action === "undo_clear")'));
    expect(undo.slice(0, 900)).toContain("hasEnded(job.driver_status as string)");
  });

  it("never lets a failed email cost the chauffeur the job", () => {
    const teller = fn.slice(fn.indexOf("const reportNoShow"), fn.indexOf("const PROGRESS_KINDS"));
    expect(teller).toContain("try {");
    expect(teller).toContain("catch");
  });
});

describe("a no show stops the live tracking", () => {
  // The chauffeur's own screen was fixed first and this was missed, which
  // meant a member, a club desk and an Apple Watch all went on showing a car
  // as working a job the chauffeur had already stood down from.
  const live = (driver_status: string | null) => ({
    status: "Dispatched",
    driver_status,
    collection_at: new Date().toISOString(),
  });

  it("reads a no show in the words Dispatch uses", () => {
    expect(DRIVER_STATUS_AS_DISPATCH.no_show).toBe("No Show");
    expect(isFinalStatus(DRIVER_STATUS_AS_DISPATCH.no_show)).toBe(true);
  });

  it("stops running the journey", () => {
    expect(stillRunning(live("pob"))).toBe(true);
    expect(stillRunning(live("clear"))).toBe(false);
    expect(stillRunning(live("no_show"))).toBe(false);
  });

  it("takes the car off the road", () => {
    expect(onTheRoad(live("arrived"))).toBe(true);
    expect(onTheRoad(live("no_show"))).toBe(false);
  });

  it("does not quietly rely on the status map alone", () => {
    // Someone removing the map entry should see this fail rather than ship a
    // car that is shown driving a job nobody turned up for.
    const source = readFileSync("src/lib/bookingLive.ts", "utf8");
    expect(source).not.toContain('driver_status !== "clear"');
  });
});

describe("what each reader is told", () => {
  // Faz was upset by wording we chose once already. A member who did not come
  // out is the subject of a conversation the office has, not of a red word on
  // their own booking before anybody has spoken to them. The desk, which is
  // operations and not the client, still reads the word the invoice uses.
  it("tells a member plainly, without the accusation", () => {
    expect(displayStatus("No Show")).toBe("Did not travel");
    expect(displayStatus("no show")).toBe("Did not travel");
  });

  it("does not soften it for the desk", () => {
    const desk = readFileSync("src/pages/McfcPortal.tsx", "utf8");
    expect(desk).toContain('statusIs(live, "No Show")');
  });
});
