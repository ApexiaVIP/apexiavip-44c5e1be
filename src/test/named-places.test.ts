import { describe, it, expect } from "vitest";
import { PLACE_GROUPS, findNamedPlace, namedPlaces } from "@/lib/namedPlaces";

describe("the places the firm uses often", () => {
  /*
   * The name is the key: it is what the member picks, what the list keys on,
   * and what the address is saved as. Two the same and one of them is
   * unreachable.
   */
  it("names every place only once", () => {
    const names = namedPlaces().map((p) => p.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it("gives every place something to look it up by", () => {
    for (const p of namedPlaces()) {
      expect(p.query.trim(), p.name).not.toBe("");
    }
  });

  it("has nothing in it that cannot be found again", () => {
    for (const p of namedPlaces()) {
      expect(findNamedPlace(p.name)).toEqual(p);
    }
  });

  it("does not answer for a name that is not on the list", () => {
    expect(findNamedPlace("The moon")).toBeNull();
    expect(findNamedPlace("")).toBeNull();
  });

  it("offers no empty group, which would read as a mistake", () => {
    expect(PLACE_GROUPS.length).toBeGreaterThan(0);
    for (const g of PLACE_GROUPS) expect(g.places.length, g.label).toBeGreaterThan(0);
  });

  /*
   * The walk between Manchester's terminals with luggage is the complaint
   * that follows dropping somebody at the wrong one.
   */
  it("keeps the terminals apart at the airports that have them", () => {
    const names = namedPlaces().map((p) => p.name);
    for (const t of [1, 2, 3]) {
      expect(names).toContain(`Manchester Airport, Terminal ${t}`);
    }
    expect(names.filter((n) => n.startsWith("Heathrow, Terminal "))).toHaveLength(4);
  });

  it("holds the training ground a good many passengers work at", () => {
    expect(findNamedPlace("City Football Academy")?.query).toMatch(/city football academy/i);
  });
});
