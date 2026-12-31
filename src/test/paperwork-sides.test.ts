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
