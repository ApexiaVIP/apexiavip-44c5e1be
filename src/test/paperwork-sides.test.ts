// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Both sides of a licence.
 *
 * Faz, 31 December: "the driving licence: it should be the front and the back
 * pictures." Source level, because what is being proved is that the side
 * reaches the office: the client chooses it, the edge function carries it,
 * and neither of them lets the back overwrite the expiry date the front set.
 */

const read = (f: string) => readFileSync(new URL(`../../${f}`, import.meta.url), "utf8");
const panel = read("src/components/driver/DriverPaperwork.tsx");
const fn = read("supabase/functions/driver/index.ts");

describe("sending the back of a licence", () => {
  it("offers a front and a back for a two sided document", () => {
    expect(panel).toContain('const TWO_SIDED = ["DVLA licence"]');
    expect(panel).toContain("The front");
    expect(panel).toContain("The back");
  });

  it("names the side on the way out", () => {
    expect(panel).toContain("side: side.current");
  });

  it("never lets the back carry the expiry or the number", () => {
    // They belong to the document, and the front is where they are read
    // from. A back sent with a blank date must not blank the real one.
    expect(panel).toContain('reference: back ? "" : reference');
    expect(panel).toContain('expiresOn: back ? "" : expiresOn');
  });

  it("leaves the panel open after one side of a two sided document", () => {
    // He is about to send the other half, and closing the panel under him
    // means starting again.
    expect(panel).toContain("if (!TWO_SIDED.includes(named))");
  });

  it("carries the side to the office, and treats anything else as the front", () => {
    expect(fn).toContain('side: body.side === "back" ? "back" : "front"');
  });
});

/**
 * Reaching your own paperwork with a job on.
 *
 * Faz, New Year's Day: "on the drivers app, I don't have anywhere to input my
 * details as a driver or to update my driving licence/passport. Is that
 * because I am admin?" It was not. The panel came off the screen entirely
 * while a job was in hand, and a chauffeur who is not also an admin has one
 * screen and no tab bar, so there was nowhere else to go.
 */
describe("my paperwork is always reachable", () => {
  const screen = read("src/pages/Driver.tsx");

  it("is on the screen whether or not a job is in hand", () => {
    expect(screen).toContain("<DriverPaperwork send={callDriver} quiet={onTheJob} />");
    expect(screen).not.toContain("{!onTheJob && <DriverPaperwork");
  });

  it("but says nothing it does not have to while he is working", () => {
    expect(panel).toContain("{!open && !done && !quiet && (");
  });

  it("and the way in stays, quiet or not", () => {
    // The heading and the button sit outside every quiet test
    expect(panel).toContain("My paperwork");
    expect(panel).toContain("Send one in");
    expect(panel).not.toContain("!quiet && (\n          <button");
  });
});
