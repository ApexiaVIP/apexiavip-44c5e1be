import { describe, it, expect, beforeEach } from "vitest";
import {
  DEFAULT_THEME,
  applyTheme,
  chromeColour,
  otherTheme,
  preferredTheme,
  rememberTheme,
  themeFor,
  themedPath,
} from "@/lib/appTheme";

beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  document.head.innerHTML = '<meta name="theme-color" content="#0b0a08" />';
});

const chrome = () =>
  document.querySelector('meta[name="theme-color"]')?.getAttribute("content");

describe("which skin a device gets", () => {
  it("is black until somebody chooses otherwise", () => {
    expect(preferredTheme()).toBe("dark");
    expect(DEFAULT_THEME).toBe("dark");
  });

  it("does not follow the phone's own light mode", () => {
    // A member who has never heard of this switch opens the app tomorrow and
    // finds it as they left it, whatever their handset is set to
    expect(preferredTheme()).toBe("dark");
  });

  it("keeps what they chose", () => {
    rememberTheme("light");
    expect(preferredTheme()).toBe("light");
    rememberTheme("dark");
    expect(preferredTheme()).toBe("dark");
  });

  it("ignores a stored value that means nothing", () => {
    localStorage.setItem("apexia-theme", "magnolia");
    expect(preferredTheme()).toBe("dark");
  });

  it("falls back to black when storage is unreadable", () => {
    const held = Object.getOwnPropertyDescriptor(window, "localStorage");
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get() {
        throw new Error("no storage in this web view");
      },
    });
    expect(preferredTheme()).toBe("dark");
    expect(() => rememberTheme("light")).not.toThrow();
    if (held) Object.defineProperty(window, "localStorage", held);
  });

  it("flips", () => {
    expect(otherTheme("dark")).toBe("light");
    expect(otherTheme("light")).toBe("dark");
  });
});

describe("putting it on the page", () => {
  it("sets the attribute the stylesheet keys off", () => {
    applyTheme("light");
    expect(document.documentElement.dataset.theme).toBe("light");
    applyTheme("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
  });

  it("moves the phone's own chrome with it, so a white app is not in a black frame", () => {
    applyTheme("light");
    expect(chrome()).toBe(chromeColour("light"));
    applyTheme("dark");
    expect(chrome()).toBe(chromeColour("dark"));
  });

  it("gives the two skins different chrome", () => {
    expect(chromeColour("light")).not.toBe(chromeColour("dark"));
  });

  it("does not fall over on a page with no theme-color tag", () => {
    document.head.innerHTML = "";
    expect(() => applyTheme("light")).not.toThrow();
    expect(document.documentElement.dataset.theme).toBe("light");
  });
});

describe("which screens the switch reaches", () => {
  it("reaches the member screens", () => {
    for (const p of ["/bookings", "/book", "/profile", "/admin", "/driver"]) {
      expect(themedPath(p, false)).toBe(true);
    }
  });

  it("reaches a screen underneath one of them", () => {
    expect(themedPath("/bookings/4821", false)).toBe(true);
  });

  it("leaves the brochure alone, which is where the night photograph is", () => {
    for (const p of ["/", "/apply", "/app", "/privacy", "/login", "/fleet/range-rover"]) {
      expect(themedPath(p, false)).toBe(false);
    }
  });

  it("is not fooled by a path that merely starts with the same letters", () => {
    expect(themedPath("/bookings-faq", false)).toBe(false);
    expect(themedPath("/driverless", false)).toBe(false);
  });

  it("reaches everything inside the installed app, brochure or not", () => {
    expect(themedPath("/", true)).toBe(true);
    expect(themedPath("/privacy", true)).toBe(true);
  });

  it("paints the brochure black even for a member who chose white", () => {
    rememberTheme("light");
    expect(themeFor("/", false)).toBe("dark");
    expect(themeFor("/bookings", false)).toBe("light");
    expect(themeFor("/", true)).toBe("light");
  });

  it("leaves everything black for a member who never chose", () => {
    expect(themeFor("/bookings", false)).toBe("dark");
    expect(themeFor("/", true)).toBe("dark");
  });
});
