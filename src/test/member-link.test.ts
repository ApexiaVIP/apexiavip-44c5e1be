// @vitest-environment node
/**
 * Whose app a desk booking shows up in.
 *
 * Iman, 31 December: "As we didn't do an export, Abi's bookings for Khaldoon
 * and his guest aren't on concourse. If we manually enter it, she won't be
 * able to see it." She was right. A member reads only the rows their own
 * account owns, and a booking written by the desk owned nobody.
 *
 * These are source-level on purpose. The risk here is not that the feature
 * fails to work, it is that it works on the wrong person: one client opening
 * their app and finding another client's journey in it. So what is pinned
 * down is the matching rule, not the plumbing.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const fn = readFileSync(
  resolve(__dirname, "../../supabase/functions/concourse-booking/index.ts"),
  "utf8",
);

describe("matching a booking to a member", () => {
  it("matches on the member's own login", () => {
    expect(fn).toContain("const memberFor = async (email: string)");
    expect(fn).toContain('.from("profiles")');
  });

  it("will not match on a telephone number", () => {
    // A desk booking carries the passenger's number, and the chairman's
    // guest is not the assistant who should be watching the car.
    const matcher = fn.slice(fn.indexOf("const memberFor"), fn.indexOf("const written"));
    expect(matcher).not.toContain("phoneKey");
    expect(matcher).not.toContain("phone");
  });

  it("refuses an address held by two accounts rather than picking one", () => {
    const matcher = fn.slice(fn.indexOf("const memberFor"), fn.indexOf("const written"));
    expect(matcher).toContain("shared.add(k)");
    expect(matcher).toContain("membersByEmail.delete(k)");
  });

  it("never hands a journey to a chauffeur's account", () => {
    const matcher = fn.slice(fn.indexOf("const memberFor"), fn.indexOf("const written"));
    expect(matcher).toContain("if (person.is_driver) continue;");
  });

  it("ignores anything that is not an address at all", () => {
    const matcher = fn.slice(fn.indexOf("const memberFor"), fn.indexOf("const written"));
    expect(matcher).toContain('!key.includes("@")');
  });

  it("reads the list once however many bookings arrive", () => {
    expect(fn).toContain("if (membersByEmail === null)");
  });
});

describe("writing the owner onto the journey", () => {
  it("leaves the owner alone when the desk named nobody", () => {
    // The upsert would otherwise write a null over a booking the member made
    // themselves, taking their own journey off their own screen.
    expect(fn).toContain("let owner: Record<string, string> = {};");
    expect(fn).toContain("if (namedMember) {");
  });

  it("carries the owner on both attempts at the write", () => {
    // The allocation columns can arrive after this function does, and the
    // retry without them must not quietly drop the member as well.
    expect(fn).toContain("{ ...row, ...owner, ...allocation }");
    expect(fn).toContain('upsert({ ...row, ...owner }, { onConflict: "reference" })');
  });

  it("says so when the address matches nobody", () => {
    // Otherwise the journey saves, the client still cannot see it, and
    // nobody finds out until they ring up.
    expect(fn).toContain("unknownMembers.push({ reference, email: namedMember })");
    expect(fn).toContain("unknownMembers,");
  });

  it("does not fail the booking when the member list cannot be read", () => {
    // A journey that reaches the chauffeur but not the member's screen is a
    // nuisance. One that reaches nobody is a car that does not turn up.
    const matcher = fn.slice(fn.indexOf("const memberFor"), fn.indexOf("const written"));
    expect(matcher).toContain("return null;");
    expect(matcher).toContain("Could not read the member list");
  });
});
