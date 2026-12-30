/**
 * The paperwork leg, which is not the cutover.
 *
 * Posting a chauffeur's badge to Concourse and sending the office's bookings
 * to Dever are two different journeys, and they were sharing one address and
 * one key. That meant the only way to let a chauffeur send a badge in was to
 * move every booking off Dever at the same moment, which is not what anybody
 * asked for and is how a car does not turn up.
 *
 * These prove the two can now be set apart, and that an office which has
 * already cut over is not changed by the split.
 */
import { describe, it, expect, afterEach } from "vitest";
import { concourseBase, concourseKey } from "../../supabase/functions/_shared/dispatch.ts";

declare global {
  var Deno: { env: { get: (key: string) => string | undefined } };
}

const settings = (env: Record<string, string>) => {
  globalThis.Deno = { env: { get: (key) => env[key] } };
};

afterEach(() => {
  delete (globalThis as { Deno?: unknown }).Deno;
});

describe("with nothing set", () => {
  it("leaves the paperwork leg switched off", () => {
    settings({});
    expect(concourseBase()).toBeNull();
    expect(concourseKey()).toBe("");
  });
});

describe("with only the paperwork leg pointed at Concourse", () => {
  it("takes paperwork, and says so", () => {
    settings({
      CONCOURSE_BASE_URL: "https://concourse.apexiavip.com",
      CONCOURSE_TRANSFER_API_KEY: "concourse-own-key",
    });
    expect(concourseBase()).toBe("https://concourse.apexiavip.com");
    expect(concourseKey()).toBe("concourse-own-key");
  });

  it("does not care that bookings still go to Dever", () => {
    settings({
      CONCOURSE_BASE_URL: "https://concourse.apexiavip.com",
      DISPATCH_BASE_URL: "",
    });
    expect(concourseBase()).toBe("https://concourse.apexiavip.com");
  });

  it("drops a trailing slash, so the path is not doubled", () => {
    settings({ CONCOURSE_BASE_URL: "https://concourse.apexiavip.com/" });
    expect(concourseBase()).toBe("https://concourse.apexiavip.com");
  });

  it("refuses a value that is not an address", () => {
    settings({ CONCOURSE_BASE_URL: "concourse" });
    expect(concourseBase()).toBeNull();
  });

  it("refuses Dever, which has no route for a badge", () => {
    settings({ CONCOURSE_BASE_URL: "https://dispatch.deversoftware.com" });
    expect(concourseBase()).toBeNull();
  });
});

describe("once the desk has cut over altogether", () => {
  it("still works from the one setting, as it did before the split", () => {
    settings({ DISPATCH_BASE_URL: "https://concourse.apexiavip.com" });
    expect(concourseBase()).toBe("https://concourse.apexiavip.com");
  });

  it("prefers its own address when both are set", () => {
    settings({
      CONCOURSE_BASE_URL: "https://concourse.apexiavip.com",
      DISPATCH_BASE_URL: "https://somewhere-else.example.com",
    });
    expect(concourseBase()).toBe("https://concourse.apexiavip.com");
  });
});
