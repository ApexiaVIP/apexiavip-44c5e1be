/**
 * The door Concourse writes a desk booking through.
 *
 * A chauffeur's day is built from rows in `bookings`, so this function is the
 * difference between a journey taken at the desk reaching a phone and not.
 * The whole of it runs as the service role, which is why what is asserted
 * here is the order of things: that nothing touches the database before the
 * key has been checked, and that standing a journey down changes a status
 * rather than removing the record a chauffeur may already be holding.
 *
 * Read from the source because the function runs on Deno and this suite does
 * not. A behaviour worth protecting that cannot be executed here is still
 * worth pinning down.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const whole = readFileSync(
  join(process.cwd(), "supabase/functions/concourse-booking/index.ts"),
  "utf8",
);

/**
 * The code, with the comments taken out.
 *
 * Because the comments explain what the code does not do, and a test that
 * reads them passes on an explanation rather than on the behaviour. The first
 * run of this file failed exactly that way: "driver_id is never written here"
 * is a sentence, not a column.
 */
const src = whole
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/^[ \t]*\/\/.*$/gm, "");

describe("the desk booking door", () => {
  it("refuses a caller without the key", () => {
    expect(src).toContain('CONCOURSE_API_KEY');
    expect(src).toMatch(/sameKey\(given, key\)/);
    expect(src).toContain("json(401,");
  });

  it("checks the key before it ever reaches the database", () => {
    const gate = src.indexOf("sameKey(given, key)");
    const client = src.indexOf("createClient(");
    expect(gate).toBeGreaterThan(-1);
    expect(client).toBeGreaterThan(-1);
    expect(gate).toBeLessThan(client);
  });

  it("compares the key in a way that does not leak it a character at a time", () => {
    expect(src).toMatch(/charCodeAt\(i\) \^ wanted\.charCodeAt\(i\)/);
    expect(src).not.toMatch(/given === key|key === given/);
  });

  it("says nothing useful when it is not configured rather than letting everybody in", () => {
    expect(src).toMatch(/if \(!key\)[\s\S]{0,200}status: 503|if \(!key\) \{[\s\S]{0,200}503/);
  });

  it("writes on the reference, so an amendment moves the one row", () => {
    expect(src).toMatch(/\.upsert\(row, \{ onConflict: "reference" \}\)/);
  });

  it("never writes driver_id, because who is driving is Dispatch's answer", () => {
    // desk_driver_id ends in driver_id, and it is the whole point of this
    // change, so the test has to tell the two columns apart rather than
    // matching on the part they have in common.
    expect(src).not.toMatch(/(?<!desk_)driver_id/);
  });

  it("writes the desk's own allocation instead", () => {
    expect(src).toContain("desk_driver_id:");
    expect(src).toContain("desk_driver_name:");
  });

  it("matches a chauffeur the same way Dispatch's allocations are matched", () => {
    expect(src).toMatch(/import \{ phoneKey \} from "\.\.\/_shared\/chauffeurMatch\.ts"/);
    expect(src).not.toMatch(/const phoneKey|function phoneKey/);
  });

  it("will not guess between two chauffeurs sharing a number", () => {
    expect(src).toMatch(/shared\.add\(k\)/);
    expect(src).toMatch(/for \(const k of shared\) chauffeursByNumber\.delete\(k\)/);
  });

  it("still writes the journey when the allocation columns are not there yet", () => {
    expect(src).toMatch(/upsert\(row, \{ onConflict: "reference" \}\)/);
    expect(src).toContain("Wrote the booking without the desk allocation");
  });

  it("stands a journey down by status and does not delete the row", () => {
    expect(src).toMatch(/status: "Cancelled"/);
    expect(src).not.toContain(".delete()");
  });

  it("refuses a journey with no collection time, which is what the day is ordered by", () => {
    expect(src).toContain("No collection time");
  });

  it("never invents a car class nobody chose", () => {
    expect(src).toContain('"Apexia car"');
    expect(src).not.toContain('"S-Class"');
  });

  it("says back which chauffeurs it could not reach, rather than only logging it", () => {
    expect(src).toContain("unreachable.push({ reference, name: who || named })");
    expect(src).toMatch(/refused,\s*\n\s*unreachable,/);
  });

  it("will not take an unbounded batch", () => {
    expect(src).toMatch(/sent\.length > 50/);
  });
});
