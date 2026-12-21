/**
 * An edge function must not declare a name it also imports.
 *
 * corporate-booking imported trySendSms from _shared/members.ts on 14
 * December while still carrying its own copy from August. TypeScript called
 * it TS2440 and the build stayed red for a week, and worse, which of the two
 * a call site reached was left to the bundler.
 */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(__dirname, "../..", "supabase/functions");

const functions = readdirSync(root, { withFileTypes: true })
  .filter((e) => e.isDirectory() && existsSync(resolve(root, e.name, "index.ts")))
  .map((e) => e.name);

/** The names a file pulls in from our own shared modules. */
const imported = (src: string) => {
  const names: string[] = [];
  for (const m of src.matchAll(/import\s*\{([^}]+)\}\s*from\s*"\.\.?\/[^"]+"/g)) {
    for (const part of m[1].split(",")) {
      const name = part.trim().split(/\s+as\s+/).pop()?.trim();
      if (name) names.push(name);
    }
  }
  return names;
};

describe("every edge function", () => {
  it("there are some to check", () => {
    expect(functions.length).toBeGreaterThan(5);
  });

  it.each(functions)("%s declares nothing it already imports", (name) => {
    const src = readFileSync(resolve(root, name, "index.ts"), "utf8");
    const clashes = imported(src).filter((n) =>
      new RegExp(`^(?:const|let|var|function|class)\\s+${n}\\b`, "m").test(src)
    );
    expect(clashes).toEqual([]);
  });
});
