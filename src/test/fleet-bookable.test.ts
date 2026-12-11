/**
 * Every car on the brochure must be bookable, and every car a member can
 * pick must be one the server accepts and can price.
 *
 * The fleet is listed in one place, but the two edge functions and the City
 * desk each keep their own list of what they will take. They used to drift:
 * a car could be live on the site and refused by the server. These checks
 * hold the lists together.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { vehicles, allVehicles } from "../data/vehicles";

const read = (p: string) => readFileSync(resolve(__dirname, "../..", p), "utf8");

/** The string entries of a named array or object literal in a source file. */
function namesIn(source: string, declaration: string): string[] {
  const at = source.indexOf(declaration);
  expect(at, `${declaration} not found`).toBeGreaterThan(-1);
  const open = source.indexOf(declaration) + declaration.length;
  const close = source.indexOf(declaration.includes("[") ? "]" : "}", open);
  return [...source.slice(open, close).matchAll(/"([^"]+)"|(\b[A-Za-z][\w-]*)\s*:/g)]
    .map((m) => m[1] ?? m[2])
    .filter(Boolean);
}

/** The numbers in a named `Record<string, number>` literal in a source file. */
function seatsIn(source: string, declaration: string): Record<string, number> {
  const at = source.indexOf(declaration);
  expect(at, `${declaration} not found`).toBeGreaterThan(-1);
  const open = at + declaration.length;
  const body = source.slice(open, source.indexOf("}", open));
  const seats: Record<string, number> = {};
  for (const m of body.matchAll(/(?:"([^"]+)"|([A-Za-z][\w-]*))\s*:\s*(\d+)/g)) {
    seats[m[1] ?? m[2]] = Number(m[3]);
  }
  return seats;
}

const sendBooking = read("supabase/functions/send-booking/index.ts");
const corporate = read("supabase/functions/corporate-booking/index.ts");
const cityDesk = read("src/pages/McfcPortal.tsx");

const onTheSite = vehicles.map((v) => v.name);

describe("the fleet a member can see", () => {
  it("has the JetClass Senzati, delivered and no longer hidden", () => {
    const senzati = allVehicles.find((v) => v.slug === "jetclass-senzati");
    expect(senzati?.name).toBe("JetClass Senzati");
    expect(senzati?.hidden).toBeUndefined();
    expect(onTheSite).toContain("JetClass Senzati");
  });

  it("seats five, and says so everywhere", () => {
    const senzati = allVehicles.find((v) => v.slug === "jetclass-senzati")!;
    expect(senzati.passengers).toBe(5);
    expect(senzati.features).toContain("Five Seats in Silk Beige Hide");
    for (const [where, source] of [
      ["corporate-booking", corporate],
      ["the City desk", cityDesk],
    ] as const) {
      expect(source, `${where} does not seat the Senzati five`)
        .toContain('"JetClass Senzati": 5,');
    }
  });

  it("says what the car actually has in it", () => {
    const senzati = allVehicles.find((v) => v.slug === "jetclass-senzati")!;
    for (const kit of [
      "Starlink Satellite Wi-Fi",
      "PlayStation 5",
      "Apple TV",
      "Every Television Channel",
      "Heated and Cooled Seats",
      "Massage Seats",
    ]) {
      expect(senzati.features).toContain(kit);
    }
  });

  it("never shows an amenity the car's own feature list does not claim", () => {
    for (const v of allVehicles) {
      for (const a of v.amenities ?? []) {
        expect(v.features, `${v.name} shows "${a.label}" and does not list it`)
          .toContain(a.label);
      }
    }
  });

  it("gives the Senzati the strip and leaves the rest of the fleet plain", () => {
    for (const v of vehicles) {
      const strip = v.amenities ?? [];
      if (v.slug === "jetclass-senzati") {
        // The booking card draws four. Fewer than that and the row looks
        // like an oversight rather than a distinction.
        expect(strip.length, "the Senzati has too thin a strip").toBeGreaterThanOrEqual(4);
        for (const kit of ["Starlink Satellite Wi-Fi", "PlayStation 5"]) {
          expect(strip.map((a) => a.label), `the Senzati stopped showing ${kit}`).toContain(kit);
        }
      } else {
        expect(strip, `${v.name} has a strip, which takes the point off the Senzati's`).toHaveLength(0);
      }
    }
  });

  it("shows every car with its own photographs", () => {
    for (const v of vehicles) {
      expect(v.image, `${v.name} has no picture`).toBeTruthy();
      expect(v.passengers, `${v.name} seats nobody`).toBeGreaterThan(0);
    }
  });
});

describe("what the server will take", () => {
  it("accepts every car on the site", () => {
    const allowed = namesIn(sendBooking, "const allowedVehicles = [");
    for (const name of onTheSite) {
      expect(allowed, `send-booking refuses ${name}`).toContain(name);
    }
  });

  it("knows the Dispatch booking class for every car on the site", () => {
    for (const [where, source] of [
      ["send-booking", sendBooking],
      ["corporate-booking", corporate],
    ] as const) {
      const classes = namesIn(source, "const vehicleToBookingClass: Record<string, string> = {");
      for (const name of onTheSite) {
        expect(classes, `${where} has no class for ${name}`).toContain(name);
      }
    }
  });

  it("knows how many seats every car on the site has", () => {
    const seats = namesIn(corporate, "const CAPACITY: Record<string, number> = {");
    for (const name of onTheSite) {
      expect(seats, `corporate-booking has no seat count for ${name}`).toContain(name);
    }
  });
});

describe("the City desk", () => {
  it("can pick every car on the site", () => {
    const offered = namesIn(cityDesk, "const VEHICLES = [");
    for (const name of onTheSite) {
      expect(offered, `the City desk cannot pick ${name}`).toContain(name);
    }
  });

  it("seats every car the same number as the brochure and the server", () => {
    const CAP = "const CAPACITY: Record<string, number> = {";
    const serverSeats = seatsIn(corporate, CAP);
    const deskSeats = seatsIn(cityDesk, CAP);
    for (const v of vehicles) {
      expect(serverSeats[v.name], `corporate-booking seats ${v.name} differently`)
        .toBe(v.passengers);
      expect(deskSeats[v.name], `the City desk seats ${v.name} differently`)
        .toBe(v.passengers);
    }
  });

  it("agrees with the server on seats", () => {
    const deskSeats = namesIn(cityDesk, "const CAPACITY: Record<string, number> = {");
    const serverSeats = namesIn(corporate, "const CAPACITY: Record<string, number> = {");
    expect([...deskSeats].sort()).toEqual([...serverSeats].sort());
  });
});
