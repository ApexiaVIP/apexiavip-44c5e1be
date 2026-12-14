/**
 * The club's day sheet has to be in the shipped apps, and the desk that
 * writes bookings has to stay out of them.
 *
 * Both halves matter. The desk is a desktop product and is aliased to a stub
 * in native builds, which is why a desk user signing in on a phone used to
 * land back on the home screen with nothing of theirs on it. The reading half
 * is a separate screen precisely so it can ship; if somebody ever adds it to
 * the alias list, the app silently loses the thing it was added for.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const read = (p: string) => readFileSync(resolve(__dirname, "../..", p), "utf8");

const viteConfig = read("vite.config.ts");
const app = read("src/App.tsx");
const tabBar = read("src/components/NativeTabBar.tsx");
const screen = read("src/pages/DeskJourneys.tsx");

describe("the day sheet in the store apps", () => {
  it("is routed", () => {
    expect(app).toContain('path="/journeys"');
    expect(app).toContain("DeskJourneys");
  });

  it("is not swapped out of the native build", () => {
    // The alias block is what removes a screen from the shipped binary
    const aliases = viteConfig.slice(viteConfig.indexOf("nativeBuild"));
    expect(aliases).toContain("McfcPortal");
    expect(aliases, "the day sheet is being aliased away from the apps").not.toContain(
      "DeskJourneys"
    );
  });

  it("the writing desk stays out of the native build", () => {
    expect(viteConfig).toContain("McfcPortalNative.tsx");
  });

  it("reaches the app's own navigation, for desk users only", () => {
    expect(tabBar).toContain('to: "/journeys"');
    expect(tabBar, "every member would get a Team tab").toContain("corporate");
  });

  it("asks the server for the desk rather than deciding for itself", () => {
    // Who may see what is the edge function's business. A screen that
    // filtered client side would be one profile edit away from leaking a
    // club's movements to the wrong desk.
    expect(screen).toContain('action: "schedule"');
    expect(screen).toContain("profile?.corporate");
    expect(screen, "the screen must not name a desk of its own").not.toMatch(
      /"mcfcw?"\s*[,;)]/
    );
  });

  it("does not offer to change anything", () => {
    for (const write of ["passenger_add", "passenger_remove", "cancel", "amend"]) {
      expect(screen, `the day sheet can ${write}, which belongs on the desk`).not.toContain(
        `"${write}"`
      );
    }
  });
});
