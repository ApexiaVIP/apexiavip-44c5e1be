import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/*
 * Where a chauffeur is, while they are signed on with nothing booked.
 *
 * The office could not see anybody on the Live map, because position was
 * only ever recorded against a running job. Standing by is exactly when the
 * desk most needs to know who is near a pickup, and it was the one state
 * that reported nothing.
 *
 * These guard the shape of that, because it is tracking a person rather than
 * a job and the limits are the whole of what makes it acceptable.
 */
const src = readFileSync("supabase/functions/driver/index.ts", "utf8");
const screen = readFileSync("src/pages/Driver.tsx", "utf8");

describe("telling the office where a chauffeur is", () => {
  it("only reports while the chauffeur is signed on", () => {
    // The shift is the consent. Signed off, nothing leaves the phone, and the
    // server refuses it even if something asks.
    const action = src.slice(src.indexOf('if (action === "whereabouts")'));
    const body = action.slice(0, action.indexOf("// --- Moving a job on"));
    expect(body).toContain('.from("driver_shifts")');
    expect(body).toContain('.is("ended_at", null)');
    expect(body).toMatch(/if \(!open\) return json\(200, \{ success: true, reported: false \}\)/);
  });

  it("never writes a whereabouts onto a booking", () => {
    const action = src.slice(src.indexOf('if (action === "whereabouts")'));
    const body = action.slice(0, action.indexOf("// --- Moving a job on"));
    expect(body).not.toContain('.from("bookings")');
    expect(body).not.toContain("driver_lat");
  });

  it("refuses a position that is not on the earth", () => {
    const action = src.slice(src.indexOf('if (action === "whereabouts")'));
    const body = action.slice(0, action.indexOf("// --- Moving a job on"));
    expect(body).toContain("lat < -90 || lat > 90 || lng < -180 || lng > 180");
  });

  it("stops while a job is running, so the job's own reporting is the one used", () => {
    expect(screen).toContain("if (!signedOnNow || reportingFor) return;");
  });

  it("asks the phone every few minutes, not every few seconds", () => {
    expect(screen).toContain("window.setInterval(say, STANDING_BY_EVERY_MS)");
  });

  it("clears its timer when the chauffeur signs off or leaves the screen", () => {
    const effect = screen.slice(screen.indexOf("if (!signedOnNow || reportingFor) return;"));
    expect(effect.slice(0, 900)).toContain("window.clearInterval(every)");
  });

  it("puts no place name to it, so nothing is spent naming a dot", () => {
    expect(screen).toContain("justPosition()");
  });

  it("tells the chauffeur when the phone will not give a position", () => {
    // Silence was the first version's fault. The office saw an empty map and
    // the only person who could fix it was the one person not told.
    expect(screen).toContain("setOfficeCannotSee(true)");
    expect(screen).toContain("The office cannot see where you are.");
  });

  it("stops saying so the moment a position goes out", () => {
    expect(screen).toContain("setOfficeCannotSee(false)");
  });
});
