/**
 * Whether the app is drawn black or white.
 *
 * Faz asked for a white version. A switch rather than a repaint, because the
 * black is the house look and it is the right one in a car at night, while
 * the white is easier on a bright screen and some people simply prefer it.
 *
 * Kept per device rather than against the member, the same reasoning as the
 * driving map in mapTheme.ts: one person wants the pale one on an iPad in an
 * office and the black one on their phone in the back of a car, and a setting
 * that follows them between the two is a setting that is wrong half the time.
 */

export type AppTheme = "light" | "dark";

const REMEMBERED = "apexia-theme";

/** Black, which is what the app has always been, and what it falls back to. */
export const DEFAULT_THEME: AppTheme = "dark";

const known = (v: unknown): v is AppTheme => v === "light" || v === "dark";

/**
 * The skin this device gets.
 *
 * Their own choice if they have made one, otherwise black. Deliberately not
 * the phone's own setting: an existing member who has never heard of this
 * switch should open the app tomorrow and find it exactly as they left it,
 * which would not be true if a phone set to light mode turned it white by
 * itself.
 */
export const preferredTheme = (): AppTheme => {
  try {
    const held = localStorage.getItem(REMEMBERED);
    if (known(held)) return held;
  } catch {
    // A web view refusing storage still gets a readable app
  }
  return DEFAULT_THEME;
};

export const rememberTheme = (theme: AppTheme): void => {
  try {
    localStorage.setItem(REMEMBERED, theme);
  } catch {
    /* nothing to be done, and nothing worth saying about it */
  }
};

export const otherTheme = (theme: AppTheme): AppTheme =>
  theme === "dark" ? "light" : "dark";

/**
 * The screens the switch reaches.
 *
 * The white version belongs to the app, not to the brochure. apexiavip.com is
 * a shop window: a night photograph of a car with the wordmark laid over it,
 * and pale text on that photograph is the whole look. Turning the public site
 * white puts near black lettering on a dark picture and loses it. The member
 * screens are a different thing, a tool somebody uses in daylight, and they
 * are what Faz was asking about.
 *
 * Inside the installed app every screen counts, because there is no brochure
 * in there: it opens straight on the member's bookings.
 */
const APP_PATHS = ["/bookings", "/book", "/profile", "/admin", "/driver"];

export const themedPath = (pathname: string, installed: boolean): boolean =>
  installed ||
  APP_PATHS.some((p) => pathname === p || pathname.startsWith(p + "/"));

/** What this particular screen should be painted. */
export const themeFor = (pathname: string, installed: boolean): AppTheme =>
  themedPath(pathname, installed) ? preferredTheme() : DEFAULT_THEME;

/**
 * What the phone paints its own chrome with, the notch bar and the bar at the
 * bottom. Left wrong, a white app sits inside a black frame.
 */
export const chromeColour = (theme: AppTheme): string =>
  theme === "light" ? "#f6f4f0" : "#0b0a08";

/**
 * Put it on the page.
 *
 * The attribute is what the stylesheet keys off, and the meta tag is what the
 * phone keys off, so both move together or neither should.
 */
export const applyTheme = (theme: AppTheme): void => {
  document.documentElement.dataset.theme = theme;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", chromeColour(theme));
};
