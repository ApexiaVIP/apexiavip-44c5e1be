import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import Nameboard from "@/components/Nameboard";
import { boardType } from "@/lib/nameboard";

const board = () => screen.getByRole("dialog", { name: /nameboard/i });

beforeEach(() => {
  vi.unstubAllGlobals();
});

describe("the board held up in arrivals", () => {
  it("shows the passenger, and the mark above them", () => {
    render(<Nameboard name="Mr Haaland" onClose={() => {}} />);
    expect(screen.getByText("Mr Haaland")).toBeInTheDocument();
    expect(screen.getByAltText("Apexia VIP")).toBeInTheDocument();
  });

  /*
   * Black is the way round the mark is drawn for. White carries further under
   * airport lighting, which is the whole reason for the tap.
   */
  it("starts black and turns white on one tap", () => {
    render(<Nameboard name="Mr Haaland" onClose={() => {}} />);
    expect(board()).toHaveStyle({ backgroundColor: "#000000" });
    fireEvent.click(screen.getByRole("button", { name: /show white/i }));
    expect(board()).toHaveStyle({ backgroundColor: "#ffffff" });
    fireEvent.click(screen.getByRole("button", { name: /show black/i }));
    expect(board()).toHaveStyle({ backgroundColor: "#000000" });
  });

  it("puts the board away when it is done with", () => {
    const onClose = vi.fn();
    render(<Nameboard name="Mr Haaland" onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: /done/i }));
    expect(onClose).toHaveBeenCalled();
  });

  /* A board held up blank is worse than no board at all. */
  it("falls back to the house name when the booking has none", () => {
    render(<Nameboard name="   " onClose={() => {}} />);
    expect(screen.getByText("Apexia VIP")).toBeInTheDocument();
  });

  it("brings a long name down a size so it still fits", () => {
    expect(boardType("Mr Haaland")).not.toEqual(boardType("Mr Jean-Baptiste Villanueva"));
    // Whitespace is not a reason to shrink anybody
    expect(boardType("  Mr Haaland  ")).toEqual(boardType("Mr Haaland"));
  });

  /*
   * A phone that dims while being held above a barrier is the point of the
   * thing lost, so the lock is taken for as long as the board is up.
   */
  it("holds the screen on while it is up, and lets go afterwards", async () => {
    const release = vi.fn().mockResolvedValue(undefined);
    const request = vi.fn().mockResolvedValue({ release });
    vi.stubGlobal("navigator", { ...navigator, wakeLock: { request } });

    const { unmount } = render(<Nameboard name="Mr Haaland" onClose={() => {}} />);
    await Promise.resolve();
    expect(request).toHaveBeenCalledWith("screen");

    unmount();
    await Promise.resolve();
    expect(release).toHaveBeenCalled();
  });
});
