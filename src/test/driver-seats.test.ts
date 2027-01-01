import { describe, expect, it } from "vitest";
import { seatsNeeded } from "@/lib/driverQueue";

/**
 * The office asked for seats on the booking rather than in the note. What a
 * chauffeur reads off the back of that is this line, so it is the line worth
 * pinning down.
 */
describe("seats the chauffeur has to fit", () => {
  it("says nothing when the car is already right", () => {
    expect(seatsNeeded({ child_seats: 0, booster_seats: 0 })).toBe("");
  });

  it("says nothing for a job booked before the field existed", () => {
    expect(seatsNeeded({})).toBe("");
    expect(seatsNeeded({ child_seats: null, booster_seats: null })).toBe("");
  });

  it("counts one seat in the singular", () => {
    expect(seatsNeeded({ child_seats: 1 })).toBe("1 child seat");
    expect(seatsNeeded({ booster_seats: 1 })).toBe("1 booster seat");
  });

  it("counts several in the plural", () => {
    expect(seatsNeeded({ child_seats: 2 })).toBe("2 child seats");
  });

  it("joins the two kinds the way somebody would say them", () => {
    expect(seatsNeeded({ child_seats: 1, booster_seats: 2 })).toBe(
      "1 child seat and 2 booster seats",
    );
  });

  it("leaves out the kind that is not wanted", () => {
    expect(seatsNeeded({ child_seats: 0, booster_seats: 1 })).toBe("1 booster seat");
  });
});
