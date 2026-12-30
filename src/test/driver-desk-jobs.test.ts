/**
 * A desk allocated job behaves like any other on a chauffeur's phone.
 *
 * Seeing a job and being able to work it are separate questions in this
 * function: the day is a query, and every action re-checks the job is yours.
 * A change that answered only the first would put the job on screen and then
 * refuse every button on it, which is worse than not showing it at all.
 *
 * Read from the source because the function runs on Deno. The rule itself is
 * tested properly in chauffeur-match.test.ts; this is about it being used in
 * every place that asks the question.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const src = readFileSync(
  join(process.cwd(), "supabase/functions/driver/index.ts"),
  "utf8",
);

describe("a chauffeur's day", () => {
  it("asks one question about whose job it is, from one place", () => {
    expect(src).toMatch(/import \{ belongsTo,[^}]*\} from "\.\.\/_shared\/chauffeurMatch\.ts"/);
    expect(src).not.toMatch(/const belongsTo|function belongsTo/);
  });

  it("leaves no action still judging by Dispatch alone", () => {
    expect(src).not.toContain("job.driver_id !== user.id");
    expect(src).not.toContain("entry.driver_id !== user.id\n        || ");
  });

  it("checks every job action with that one rule", () => {
    // Five actions ask whether a job is this chauffeur's: moving it on,
    // noting a waypoint, changing the destination, the job report, and
    // answering yes or no to the job in the first place.
    expect(src.match(/belongsTo\(job, user\.id\)/g)?.length).toBe(5);
  });

  it("asks for the desk column wherever it judges ownership", () => {
    /*
     * Only the reads that go on to judge ownership. The discovery read above
     * them deliberately asks for less: it picks references to put to
     * Dispatch, and a desk allocated job is already in it because its
     * driver_id is null.
     */
    const judging = [...src.matchAll(/\.select\("(reference, driver_id[^"]*)"\)[\s\S]{0,200}?belongsTo\(job, user\.id\)/g)];
    expect(judging.length).toBe(5);
    for (const m of judging) expect(m[1]).toContain("desk_driver_id");
  });

  it("builds the day from both, with Dispatch's own jobs first", () => {
    expect(src).toContain("driver_id.eq.${user.id},and(driver_id.is.null,desk_driver_id.eq.${user.id})");
  });

  it("still opens if the desk column is not there yet", () => {
    expect(src).toContain("const dispatchOnly = `driver_id.eq.${user.id}`");
    expect(src).toMatch(/\[full, dispatchOnly\], \[columns, dispatchOnly\]/);
  });

  it("never lets the desk column decide a job Dispatch has named", () => {
    // The day's filter and the per-action rule have to agree. Both say a desk
    // allocation counts only where driver_id is null.
    expect(src).toContain("and(driver_id.is.null,desk_driver_id.eq.");
  });
});
