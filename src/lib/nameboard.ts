/**
 * How big the name is set on the board held up in arrivals.
 *
 * A long one has to come down a size or it wraps to three lines and ends up
 * smaller than if it had been set smaller to begin with. The sizes are in
 * viewport units so the board fills whichever way the phone is held.
 */
export const boardType = (name: string) =>
  name.trim().length <= 14 ? "clamp(2.75rem, 13vw, 9rem)" : "clamp(2rem, 8.5vw, 6rem)";
