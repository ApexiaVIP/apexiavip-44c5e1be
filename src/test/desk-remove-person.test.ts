/**
 * A desk adds its own people. Only Apexia takes one off.
 *
 * Decided 21 December. A name coming off the list changes who the club can
 * move, so it is not left to a mis-click on a shared desk login. Hiding the
 * button is not enough on its own: the action is reachable without it, so the
 * server has to be the thing that says no.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const read = (p: string) => readFileSync(resolve(__dirname, "../..", p), "utf8");
const fn = read("supabase/functions/corporate-booking/index.ts");
const portal = read("src/pages/McfcPortal.tsx");

/** The remove action's own code, up to wherever the next action starts. */
const removeBranch = (() => {
  const from = fn.indexOf('if (action === "passenger_remove")');
  const next = fn.indexOf('if (action === "', from + 10);
  return fn.slice(from, next === -1 ? undefined : next);
})();

describe("the server", () => {
  it("has a remove action to protect", () => {
    expect(removeBranch).toContain("passenger_remove");
  });

  it("asks whether the caller is Apexia", () => {
    expect(removeBranch).toContain("callerIsAdmin()");
  });

  it("asks before it retires anybody, not after", () => {
    expect(removeBranch.indexOf("callerIsAdmin()")).toBeLessThan(
      removeBranch.indexOf(".update(")
    );
  });

  it("tells the club who to ask instead", () => {
    expect(removeBranch).toContain("Ask Apexia to take somebody off the list");
  });

  it("works the role out once, in one place", () => {
    // Two copies of this check is how one of them later gets forgotten
    expect((fn.match(/_role: "admin"/g) ?? []).length).toBe(1);
  });
});

describe("the portal", () => {
  it("shows the remove button to us and nobody else", () => {
    const panel = portal.slice(portal.indexOf("onClick={removePerson}") - 400);
    expect(panel.slice(0, 400)).toContain("isAdmin && (");
  });
});
