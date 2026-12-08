import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import SavedAddressChips from "@/components/SavedAddressChips";

const address = (label: string, is_home = false, is_work = false) => ({
  id: label,
  label,
  line1: "1 Water Street",
  line2: "",
  town: "Manchester",
  postcode: "M3 4JQ",
  country: "United Kingdom",
  is_home,
  is_work,
});

describe("offering saved addresses on the booking form", () => {
  /*
   * The public website uses the same form, where nobody is signed in. An
   * empty "Saved" heading over nothing would look broken.
   */
  it("shows nothing at all when there is nothing saved", () => {
    const { container } = render(<SavedAddressChips addresses={[]} onPick={() => {}} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("hands the chosen address to the form", () => {
    const onPick = vi.fn();
    render(<SavedAddressChips addresses={[address("Home", true)]} onPick={onPick} />);
    fireEvent.click(screen.getByRole("button", { name: /home/i }));
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ postcode: "M3 4JQ" }));
  });

  it("says which address each one is, for anybody with two of them", () => {
    render(
      <SavedAddressChips addresses={[address("Home", true), address("The office")]} onPick={() => {}} />,
    );
    expect(screen.getByRole("button", { name: /the office/i })).toHaveAttribute(
      "title",
      "1 Water Street, Manchester, M3 4JQ",
    );
  });
});

describe("a work address on the booking form", () => {
  it("is offered the same way home is", () => {
    const onPick = vi.fn();
    render(
      <SavedAddressChips addresses={[address("The academy", false, true)]} onPick={onPick} />,
    );
    fireEvent.click(screen.getByRole("button", { name: /the academy/i }));
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ is_work: true }));
  });
});

describe("standing the saved row down once one is taken", () => {
  const home = address("Home", true);
  const at = (a: ReturnType<typeof address>) => ({ line1: a.line1, postcode: a.postcode });

  /*
   * The fields it fills are below the fold on a phone, so a row that sat
   * there untouched read as a tap that had not registered.
   */
  it("shows the one taken, and not the rest", () => {
    render(
      <SavedAddressChips
        addresses={[home, address("The office")]}
        onPick={() => {}}
        current={at(home)}
      />,
    );
    expect(screen.getByText("Home")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /the office/i })).toBeNull();
  });

  it("offers them all again when asked to change", () => {
    render(
      <SavedAddressChips
        addresses={[home, address("The office")]}
        onPick={() => {}}
        current={at(home)}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /change/i }));
    expect(screen.getByRole("button", { name: /the office/i })).toBeInTheDocument();
  });

  /* A gate code on the second line is a note, not a different address. */
  it("stays taken when the member adds to the address", () => {
    render(
      <SavedAddressChips
        addresses={[home, address("The office")]}
        onPick={() => {}}
        current={{ line1: " 1 WATER street ", postcode: "m34jq" }}
      />,
    );
    expect(screen.queryByRole("button", { name: /the office/i })).toBeNull();
  });

  it("offers them all again when the address is typed over", () => {
    render(
      <SavedAddressChips
        addresses={[home, address("The office")]}
        onPick={() => {}}
        current={{ line1: "40 Bridge Street", postcode: "M3 3BT" }}
      />,
    );
    expect(screen.getByRole("button", { name: /the office/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /change/i })).toBeNull();
  });

  /* The public website passes nothing, and behaves as it always did. */
  it("offers them all when the form says nothing about what is in it", () => {
    render(<SavedAddressChips addresses={[home, address("The office")]} onPick={() => {}} />);
    expect(screen.getByRole("button", { name: /the office/i })).toBeInTheDocument();
  });
});
