/**
 * Adding somebody to a club desk's own list.
 *
 * Both City desks reported that they could not add a person. The screen was
 * there, the server action was there, and the group picker showed a group.
 * What was sent was an empty group, because the picker only wrote to state
 * when somebody changed it, and the server rightly refused. Only a desk
 * limited to exactly one group could add anyone.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { groupToAdd } from "@/lib/desk";

const GROUPS = ["First Team", "Management", "Executives"];

describe("which group a new person joins", () => {
  it("is the one on show when the desk has not touched the picker", () => {
    expect(groupToAdd("", GROUPS)).toBe("First Team");
  });

  it("is whatever the desk picked instead", () => {
    expect(groupToAdd("Executives", GROUPS)).toBe("Executives");
  });

  it("is the only group an assistant is allowed, with no picker shown", () => {
    expect(groupToAdd("", ["Executives"])).toBe("Executives");
  });

  it("is still their own first group once they have picked within it", () => {
    expect(groupToAdd("Management", ["Management", "First Team"])).toBe("Management");
  });

  it("is empty only when nothing at all is on offer", () => {
    expect(groupToAdd("", [])).toBe("");
  });
});

describe("the portal", () => {
  const portal = readFileSync(
    resolve(__dirname, "../..", "src/pages/McfcPortal.tsx"),
    "utf8"
  );

  it("shows and sends the same group", () => {
    // Two places used to work it out separately, which is how they drifted
    const uses = portal.match(/groupToAdd\(newPersonGroup, addableGroups\)/g) ?? [];
    expect(uses.length).toBe(2);
  });

  it("no longer decides the group from the profile at the moment of adding", () => {
    expect(portal).not.toContain("corporate_groups?.length === 1 ? profile.corporate_groups[0]");
  });
});

/**
 * Who widened the list.
 *
 * A name on a desk's list can be booked a club-paid car, so adding one is a
 * spending decision, and it used to be an anonymous one: the row looked the
 * same whether the club's travel manager added a new signing or somebody on a
 * shared desk login added themselves. The add stays with the desk, because
 * waiting on us for every arrival would make the list wrong rather than safe.
 * What changed is that it is signed, and that somebody outside the desk hears
 * about it the same day rather than weeks later over an invoice.
 */
describe("signing an addition", () => {
  const fn = readFileSync(
    resolve(__dirname, "../..", "supabase/functions/corporate-booking/index.ts"),
    "utf8"
  );

  /** The add action's own code, up to wherever the next action starts. */
  const addBranch = (() => {
    const from = fn.indexOf('if (action === "passenger_add")');
    const next = fn.indexOf('if (action === "', from + 10);
    return fn.slice(from, next === -1 ? undefined : next);
  })();

  it("has an add action to sign", () => {
    expect(addBranch).toContain("passenger_add");
  });

  it("names the author on a new row and on one brought back", () => {
    expect((addBranch.match(/added_by: userData\.user\.id/g) ?? []).length).toBe(2);
  });

  it("takes the author from the session, never from the request", () => {
    expect(addBranch).not.toMatch(/added_by: body\./);
  });

  it("tells the office both times", () => {
    expect((addBranch.match(/tellTheOffice\(/g) ?? []).length).toBe(2);
  });

  it("stays quiet when the person adding is one of ours", () => {
    const teller = fn.slice(fn.indexOf("const tellTheOffice"));
    expect(teller.slice(0, 400)).toContain("if (await callerIsAdmin()) return;");
  });

  it("never costs the desk the add if the email fails", () => {
    const teller = fn.slice(fn.indexOf("const tellTheOffice"), fn.indexOf('if (action === "passenger_add")'));
    expect(teller).toContain("try {");
    expect(teller).toContain("console.error(\"Passenger added email failed:\"");
  });
});
