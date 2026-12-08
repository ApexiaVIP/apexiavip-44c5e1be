import { describe, it, expect } from "vitest";
import {
  addressLine,
  addressUsable,
  blankAddress,
  fromPlace,
  kindOf,
  labelTaken,
  sameDoor,
  sortAddresses,
} from "@/lib/addressBook";

const at = (label: string, is_home = false, id = label) => ({ id, label, is_home });
const work = (label: string) => ({ id: label, label, is_home: false, is_work: true });

describe("the order addresses are offered in", () => {
  it("puts home first however it is named", () => {
    const rows = sortAddresses([at("Zoo"), at("The flat", true), at("Airport")]);
    expect(rows.map((r) => r.label)).toEqual(["The flat", "Airport", "Zoo"]);
  });

  /*
   * Both ends of the journey most often made. A training ground beginning with
   * C would otherwise sit below the airport.
   */
  it("puts work second, above everywhere else", () => {
    const rows = sortAddresses([at("Airport"), work("The academy"), at("The flat", true)]);
    expect(rows.map((r) => r.label)).toEqual(["The flat", "The academy", "Airport"]);
  });

  it("still sorts a book saved before work addresses existed", () => {
    const rows = sortAddresses([at("Zoo"), at("Home", true)]);
    expect(rows.map((r) => r.label)).toEqual(["Home", "Zoo"]);
  });

  it("leaves the list it was given alone", () => {
    const given = [at("Zoo"), at("Airport")];
    sortAddresses(given);
    expect(given.map((r) => r.label)).toEqual(["Zoo", "Airport"]);
  });
});

describe("naming an address", () => {
  const rows = [at("Home"), at("The office")];

  it("spots the same name in a different case", () => {
    expect(labelTaken(rows, " home ")).toBe(true);
  });

  it("lets a member keep the name of the one they are editing", () => {
    expect(labelTaken(rows, "Home", "Home")).toBe(false);
  });

  it("does not treat an empty name as taken", () => {
    expect(labelTaken(rows, "   ")).toBe(false);
  });
});

describe("what a car can actually be sent to", () => {
  it("wants a street and something to find it by", () => {
    expect(addressUsable({ ...blankAddress(), line1: "1 Water Street" })).toBe(false);
    expect(addressUsable({ ...blankAddress(), line1: "1 Water Street", postcode: "M3 4JQ" })).toBe(
      true,
    );
    expect(addressUsable({ ...blankAddress(), line1: "1 Water Street", town: "Manchester" })).toBe(
      true,
    );
  });

  it("will not save a postcode on its own", () => {
    expect(addressUsable({ ...blankAddress(), postcode: "M3 4JQ" })).toBe(false);
  });
});

describe("reading an address back", () => {
  it("leaves out the parts that are not filled in", () => {
    expect(
      addressLine({ line1: "1 Water Street", line2: "", town: "Manchester", postcode: "M3 4JQ" }),
    ).toBe("1 Water Street, Manchester, M3 4JQ");
  });
});

describe("taking an address from a search result", () => {
  it("falls back to the United Kingdom when the search gives no country", () => {
    const place = { label: "x", line1: "1 Water Street", line2: "", town: "Manchester", postcode: "M3 4JQ", country: "" };
    expect(fromPlace(place).country).toBe("United Kingdom");
  });
});

describe("which fixed place an address is", () => {
  it("names home, work, or neither", () => {
    expect(kindOf({ is_home: true, is_work: false })).toBe("home");
    expect(kindOf({ is_home: false, is_work: true })).toBe("work");
    expect(kindOf({ is_home: false, is_work: false })).toBe("other");
  });

  /*
   * The database refuses both at once. If one ever arrived anyway, home is
   * the safer thing to call it: it is the one the member set first.
   */
  it("calls it home if a row somehow claims both", () => {
    expect(kindOf({ is_home: true, is_work: true })).toBe("home");
  });
});

describe("telling whether two addresses are the same door", () => {
  const home = { line1: "1 Water Street", postcode: "M3 4JQ" };

  it("ignores spacing and case in both", () => {
    expect(sameDoor(home, { line1: " 1  water STREET ", postcode: "m34jq" })).toBe(true);
  });

  it("says no to a different street at the same postcode", () => {
    expect(sameDoor(home, { line1: "2 Water Street", postcode: "M3 4JQ" })).toBe(false);
  });

  it("says no to the same street at a different postcode", () => {
    expect(sameDoor(home, { line1: "1 Water Street", postcode: "M1 1AA" })).toBe(false);
  });

  /* An empty form is not every address at once. */
  it("never matches on nothing", () => {
    expect(sameDoor({ line1: "", postcode: "" }, { line1: "", postcode: "" })).toBe(false);
  });
});
