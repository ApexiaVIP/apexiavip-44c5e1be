import { describe, expect, it } from "vitest";
import { whereShort } from "@/lib/driverQueue";

/**
 * Faz's Sunday job: the postcode came in written into the address rather than
 * in its own field, which is what pushed the passenger's name off the line.
 */
describe("whereShort", () => {
  it("uses the postcode where there is one", () => {
    expect(whereShort({ line1: "Signature Aviation, Hangar 7", town: "Manchester", postcode: "M90 5NE" }))
      .toBe("M90 5NE");
  });

  it("falls back to the town, not the whole address", () => {
    expect(whereShort({ line1: "Signature Aviation, Hangar 7, Fairey's Way", town: "Manchester M90 5NE" }))
      .toBe("Manchester M90 5NE");
  });

  it("falls back to line1 only when there is nothing else", () => {
    expect(whereShort({ line1: "Hangar 7" })).toBe("Hangar 7");
  });

  it("is empty for a job with no pickup at all", () => {
    expect(whereShort(null)).toBe("");
    expect(whereShort(undefined)).toBe("");
    expect(whereShort({})).toBe("");
  });

  it("treats a blank postcode as no postcode", () => {
    expect(whereShort({ town: "Wilmslow", postcode: "   " })).toBe("Wilmslow");
  });
});
