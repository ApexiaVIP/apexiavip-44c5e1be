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
