import { describe, expect, it } from "vitest";
import { hasBeenAboard } from "@/lib/driverQueue";

/**
 * The job Faz was sitting on when he photographed the screen: he had reached
 * the pickup and nobody had been in the car, and the button offered to put
 * the passenger "back" on board.
 */
describe("hasBeenAboard", () => {
  const w = (booking_reference: string, kind: string) => ({ booking_reference, kind });

  it("is false with nothing recorded at all", () => {
    expect(hasBeenAboard([], "001813")).toBe(false);
  });

  it("is false at the pickup, before anybody is in the car", () => {
    const seen = [w("001813", "en_route"), w("001813", "arrived")];
    expect(hasBeenAboard(seen, "001813")).toBe(false);
  });

  it("is true once the passenger has been picked up", () => {
    const seen = [w("001813", "arrived"), w("001813", "pob")];
    expect(hasBeenAboard(seen, "001813")).toBe(true);
  });

  it("is true for a passenger who stepped out and is being waited for", () => {
    const seen = [w("001813", "pob"), w("001813", "waiting")];
    expect(hasBeenAboard(seen, "001813")).toBe(true);
  });

  it("does not borrow a pickup from another job", () => {
    const seen = [w("001832", "pob"), w("001813", "arrived")];
    expect(hasBeenAboard(seen, "001813")).toBe(false);
  });

  it("counts a second pickup on the same job", () => {
    const seen = [w("001813", "pob"), w("001813", "waiting"), w("001813", "pob")];
    expect(hasBeenAboard(seen, "001813")).toBe(true);
  });
});
