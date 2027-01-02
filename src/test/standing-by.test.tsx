import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

import StandingBy from "@/components/StandingBy";

/**
 * A chauffeur with no job, saying what he is doing.
 *
 * Faz, 2 January: "Sometimes we have drivers on standby, and they have no
 * jobs. Should we have something where they have a comments box or a standby,
 * and they click and they just type in where they're going? It could be a car
 * wash, it could be picking things up, it could be going to cash and carries."
 */
const onSay = vi.fn();
beforeEach(() => onSay.mockReset());

describe("saying what you are doing on standby", () => {
  it("asks plainly when he has said nothing", () => {
    render(<StandingBy doing={null} saidAt={null} pending={false} onSay={onSay} />);
    expect(screen.getByText(/what are you doing/i)).toBeInTheDocument();
  });

  it("offers the errands as taps, because a box in a moving car stays blank", () => {
    render(<StandingBy doing={null} saidAt={null} pending={false} onSay={onSay} />);
    fireEvent.click(screen.getByRole("button", { name: "Car wash" }));
    expect(onSay).toHaveBeenCalledWith("Car wash");
  });

  it("takes anything else typed, because Faz said it could be anything", () => {
    render(<StandingBy doing={null} saidAt={null} pending={false} onSay={onSay} />);
    fireEvent.change(screen.getByLabelText(/what you are doing/i), {
      target: { value: "  Dropping keys at Signature  " },
    });
    fireEvent.click(screen.getByRole("button", { name: /tell them/i }));
    expect(onSay).toHaveBeenCalledWith("Dropping keys at Signature");
  });

  it("will not send an empty box as a note", () => {
    render(<StandingBy doing={null} saidAt={null} pending={false} onSay={onSay} />);
    fireEvent.change(screen.getByLabelText(/what you are doing/i), {
      target: { value: "   " },
    });
    fireEvent.click(screen.getByRole("button", { name: /tell them/i }));
    expect(onSay).not.toHaveBeenCalled();
  });

  it("shows him what the office can see, and when he said it", () => {
    render(<StandingBy doing="Cash and carry" saidAt="09:42" pending={false} onSay={onSay} />);
    expect(screen.getByText(/the office can see/i)).toBeInTheDocument();
    expect(screen.getByText(/cash and carry/i)).toBeInTheDocument();
    expect(screen.getByText(/since 09:42/i)).toBeInTheDocument();
  });

  it("clears it with an empty note when he has finished", () => {
    render(<StandingBy doing="Car wash" saidAt="09:42" pending={false} onSay={onSay} />);
    fireEvent.click(screen.getByRole("button", { name: /finished/i }));
    expect(onSay).toHaveBeenCalledWith("");
  });

  it("puts the old note in the box to be changed rather than losing it", () => {
    render(<StandingBy doing="Car wash" saidAt="09:42" pending={false} onSay={onSay} />);
    fireEvent.click(screen.getByRole("button", { name: /change it/i }));
    expect(screen.getByLabelText(/what you are doing/i)).toHaveValue("Car wash");
    // And nothing is sent until he says so: the office is reading the old one
    expect(onSay).not.toHaveBeenCalled();
  });

  it("can be left as it was", () => {
    render(<StandingBy doing="Car wash" saidAt="09:42" pending={false} onSay={onSay} />);
    fireEvent.click(screen.getByRole("button", { name: /change it/i }));
    fireEvent.click(screen.getByRole("button", { name: /leave it as it is/i }));
    expect(screen.getByText(/the office can see/i)).toBeInTheDocument();
    expect(onSay).not.toHaveBeenCalled();
  });

  it("takes nothing while a press is still in flight", () => {
    render(<StandingBy doing={null} saidAt={null} pending onSay={onSay} />);
    fireEvent.click(screen.getByRole("button", { name: "Car wash" }));
    expect(onSay).not.toHaveBeenCalled();
  });
});
