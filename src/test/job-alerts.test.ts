/**
 * Job alerts, checked where they can actually go wrong.
 *
 * The encryption has its own test against the standard. This is about the
 * decisions around it: whose phone a row belongs to, when a phone is allowed
 * to ring, and what a notification is allowed to say out loud.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const read = (path: string) => readFileSync(resolve(__dirname, "../..", path), "utf8");

const driver = read("supabase/functions/driver/index.ts");
const desk = read("supabase/functions/concourse-booking/index.ts");
const worker = read("public/push-sw.js");
const vite = read("vite.config.ts");
const client = read("src/lib/push.ts");

/** The part of a function that handles one action. */
const branch = (source: string, action: string) => {
  const from = source.indexOf(`if (action === "${action}")`);
  expect(from, `nothing handles ${action}`).toBeGreaterThan(-1);
  const next = source.indexOf('if (action === "', from + 10);
  const day = source.indexOf("// --- The chauffeur's day ---", from);
  const to = next > -1 && next < day ? next : day;
  return source.slice(from, to);
};

describe("a chauffeur turning alerts on", () => {
  it("is answered before the day is, or the answer comes back as a day", () => {
    // An older function that does not know the action falls through to the
    // day and returns jobs. The app spots that and says so, but only because
    // these sit above it
    const day = driver.indexOf("// --- The chauffeur's day ---");
    for (const action of ["push_key", "push_on", "push_off", "push_test"]) {
      const at = driver.indexOf(`if (action === "${action}")`);
      expect(at, `${action} is not handled`).toBeGreaterThan(-1);
      expect(at, `${action} is handled after the day`).toBeLessThan(day);
    }
  });

  it("files the phone against whoever is signed in, never a name in the body", () => {
    const on = branch(driver, "push_on");
    expect(on).toContain("user_id: user.id");
    expect(on).not.toContain("body.user_id");
    expect(on).not.toContain("body.driver");
  });

  it("refuses an address that is not a push service", () => {
    const on = branch(driver, "push_on");
    expect(on).toContain('endpoint.startsWith("https://")');
  });

  it("only ever forgets his own phone", () => {
    // The endpoint is long and unguessable, but a row keyed on it is still
    // somebody's handset. Without this a chauffeur could silence another
    const off = branch(driver, "push_off");
    expect(off).toContain('.eq("endpoint", endpoint)');
    expect(off).toContain('.eq("user_id", user.id)');
  });

  it("hands out the public key and never the private one", () => {
    const key = branch(driver, "push_key");
    expect(key).toContain("pushPublicKey()");
    expect(driver).not.toContain("VAPID_PRIVATE_KEY");
  });
});

describe("when a phone is allowed to ring", () => {
  it("only when the chauffeur on the job has changed", () => {
    // Re-sending the same allocation is routine: the desk saves a job twice,
    // amends a note, re-syncs. None of that is news
    expect(desk).toContain("moving.desk_driver_id !== wasWith");
    expect(desk).toContain("now !== wasWith");
  });

  it("says amended rather than new when it is the same chauffeur at a new time", () => {
    expect(desk).toContain('wasAt !== row.collection_at');
    expect(desk).toContain('"changed"');
  });

  it("tells the chauffeur a job he holds has been called off", () => {
    const standDown = desk.slice(desk.indexOf("if (one.cancelled === true)"));
    expect(standDown.slice(0, 900)).toContain('alertChauffeur(wasWith, "off"');
  });

  it("tells the desk which references actually reached a phone", () => {
    // The quiet failure this whole link exists to prevent is a job that saved
    // and a phone that stayed silent
    expect(desk).toContain("alerted,");
  });
});

describe("what a notification says out loud", () => {
  it("never carries the passenger's name", () => {
    // It shows on a locked phone, face up on a dashboard. The reference, the
    // time and the postcode are enough to know whether to open the app
    const alert = desk.slice(desk.indexOf("const alertChauffeur"), desk.indexOf("const allocationFor"));
    expect(alert).not.toContain("row.name");
    expect(alert).not.toContain("one.name");
    expect(alert).not.toContain("booking.name");
    expect(alert).toContain("reference");
  });

  it("carries no telephone number", () => {
    const alert = desk.slice(desk.indexOf("const alertChauffeur"), desk.indexOf("const allocationFor"));
    expect(alert).not.toContain("phone");
  });
});

describe("the worker that shows it", () => {
  it("is pulled into the generated service worker", () => {
    // Without this the message arrives and nothing appears, which on Android
    // is worse than silence: the browser posts its own "site updated" notice
    expect(vite).toContain('importScripts: ["/push-sw.js"]');
  });

  it("handles a push and a tap on it", () => {
    expect(worker).toContain('addEventListener("push"');
    expect(worker).toContain('addEventListener("notificationclick"');
    expect(worker).toContain("showNotification");
  });

  it("replaces an earlier line about the same job, and still makes a noise", () => {
    expect(worker).toContain("tag: message.tag");
    expect(worker).toContain("renotify: true");
  });

  it("lands him on the driving screen", () => {
    expect(worker).toContain('"/driver"');
  });
});

describe("the phone's side", () => {
  it("asks only when he presses the button", () => {
    // requestPermission outside a tap is how a browser decides to stop asking
    expect(client).toContain("Notification.requestPermission");
    expect(client).toContain("export const turnOnPush");
  });

  it("keeps the subscription it already has rather than issuing a new address", () => {
    // Resubscribing changes the endpoint, which leaves the office holding an
    // address it believes rings and does not
    expect(client).toContain("await reg.pushManager.getSubscription()) ??");
  });

  it("insists every message is signed", () => {
    expect(client).toContain("userVisibleOnly: true");
    expect(client).toContain("applicationServerKey");
  });
});
