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
    // Every write of a journey goes in on the reference. Anything else
    // leaves a stale copy of the booking beside the corrected one.
    const writes = src.match(/\.upsert\([^)]*\)/g) ?? [];
    expect(writes.length).toBeGreaterThan(0);
    for (const write of writes) expect(write).toContain('onConflict: "reference"');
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
    // The retry drops the allocation and keeps the journey, because a column
    // that has not migrated yet must not take the booking down with it. It
    // keeps the member too: losing them here would save the journey and
    // still leave the client unable to see it.
    expect(src).toMatch(/upsert\(\{ \.\.\.row, \.\.\.owner \}, \{ onConflict: "reference" \}\)/);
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

  /*
   * The desk allocates long after the journey was taken. By then the member's
   * own booking holds the car they chose and whether it is their own car, and
   * re-sending the desk's plainer copy of the journey would replace both
   * without anybody noticing. So an allocation moves the two desk columns and
   * leaves the journey exactly as the member made it.
   */
  it("moves only the desk columns when told only the allocation", () => {
    expect(src).toContain("one.allocationOnly === true");
    const branch = src.slice(src.indexOf("one.allocationOnly === true"));
    const body = branch.slice(0, branch.indexOf("continue;"));
    // The update carries the two desk columns and nothing else, however the
    // value gets there: it is held in a variable now so the alert beneath can
    // see who the job moved to
    expect(body).toContain("await allocationFor(one, reference)");
    expect(body).toContain(".update(moving)");
    expect(body).toContain('.eq("reference", reference)');
    expect(body).not.toContain("upsert");
    expect(body).not.toContain("vehicle");
    expect(body).not.toContain("journey_type");
    expect(body).not.toContain("notes");
  });

  it("says so rather than passing over a journey it does not hold", () => {
    expect(src).toContain("No such journey on the platform");
  });

  it("still reports an unreachable chauffeur on an allocation, which is the point of it", () => {
    const branch = src.slice(src.indexOf("one.allocationOnly === true"));
    const body = branch.slice(0, branch.indexOf("continue;"));
    expect(body).toContain("allocationFor(one, reference)");
    expect(src).toMatch(/const allocationFor = async[\s\S]*?unreachable\.push/);
  });

  it("never touches Dispatch's own answer about who is driving", () => {
    expect(src).not.toMatch(/(?<!desk_)driver_id:/);
  });
});
