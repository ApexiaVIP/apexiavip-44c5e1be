/**
 * What a chauffeur's progress on a job is allowed to be.
 *
 * Twice now the app has written a driver_status the database did not allow,
 * and twice every press of the button failed on the first write with nothing
 * on the screen to explain it. No Show on 27 December, then Accept on
 * 30 December, which was refused for a day with the chauffeur told only that
 * the job would not save.
 *
 * A guard of exactly this shape already existed for waypoint kinds, written
 * after the first time. It was never extended to the column beside it. This
 * is that column.
 *
 * Nothing in TypeScript can see a CHECK constraint, so this reads the last
 * one in the migrations and holds it against the statuses the code actually
 * writes.
 */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const MIGRATIONS = join(process.cwd(), "supabase", "migrations");
const FUNCTIONS = join(process.cwd(), "supabase", "functions");

/** The statuses the live constraint allows, from the last migration to set it. */
const allowed = (): string[] => {
  const touching = readdirSync(MIGRATIONS)
    .filter((name) => name.endsWith(".sql"))
    .sort()
    .map((name) => readFileSync(join(MIGRATIONS, name), "utf8"))
    .filter((sql) => sql.includes("bookings_driver_status_check"));
  const last = touching[touching.length - 1];
  expect(last, "no migration defines bookings_driver_status_check").toBeTruthy();

  const check = last.slice(last.lastIndexOf("ADD CONSTRAINT bookings_driver_status_check"));
  const list = check.slice(check.indexOf("IN ("));
  return [...list.slice(0, list.indexOf(")")).matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
};

/** Every status the edge functions put on a booking, read off the code itself. */
const written = (): string[] => {
  const statuses = new Set<string>();
  for (const folder of readdirSync(FUNCTIONS, { withFileTypes: true })) {
    if (!folder.isDirectory()) continue;
    let source: string;
    try {
      source = readFileSync(join(FUNCTIONS, folder.name, "index.ts"), "utf8");
    } catch {
      continue;
    }

    // Written one at a time, as Accept does.
    for (const m of source.matchAll(/driver_status:\s*"([a-z_]+)"/g)) statuses.add(m[1]);

    // Written from the list the phone is allowed to send, as progress does.
    const kinds = /const PROGRESS_KINDS = \[([^\]]+)\]/.exec(source);
    if (kinds) for (const m of kinds[1].matchAll(/"([a-z_]+)"/g)) statuses.add(m[1]);
  }
  return [...statuses];
};

describe("what a chauffeur's progress may be", () => {
  it("allows every status the edge functions write", () => {
    const permitted = allowed();
    for (const status of written()) {
      expect(permitted, `the database refuses driver_status "${status}"`).toContain(status);
    }
  });

  it("allows a chauffeur to accept a job", () => {
    expect(allowed()).toContain("accepted");
  });

  it("allows a chauffeur to report a no show", () => {
    expect(allowed()).toContain("no_show");
  });

  it("allows every step of a job, so a day can be reconstructed", () => {
    const permitted = allowed();
    for (const step of ["en_route", "arrived", "pob", "waiting", "clear"]) {
      expect(permitted).toContain(step);
    }
  });

  it("actually found the statuses, rather than passing on an empty list", () => {
    expect(written()).toContain("accepted");
    expect(written().length).toBeGreaterThanOrEqual(6);
  });
});
