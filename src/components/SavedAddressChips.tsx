import { useState } from "react";
import { Briefcase, Check, Home, MapPin } from "lucide-react";
import { addressLine, sameDoor, type SavedAddress } from "@/lib/addressBook";

interface SavedAddressChipsProps {
  addresses: SavedAddress[];
  onPick: (a: SavedAddress) => void;
  /** What the form holds for this address now, so the chosen one can be shown */
  current?: { line1: string; postcode: string };
}

const Marker = ({ a }: { a: SavedAddress }) =>
  a.is_home ? (
    <Home className="w-3 h-3 text-champagne" />
  ) : a.is_work ? (
    <Briefcase className="w-3 h-3 text-champagne" />
  ) : (
    <MapPin className="w-3 h-3 text-champagne" />
  );

const heading = "text-smoke/70 text-[10px] tracking-[0.2em] uppercase mr-1";

/**
 * The member's saved addresses, offered above an address search.
 *
 * Home and work come first, which the sort takes care of, so the two ends of
 * most journeys are the two nearest the thumb.
 *
 * Tapping one fills the fields below, which leaves them visible and editable:
 * a flat number or a gate code often differs from the address on file, and a
 * picker that hid the fields would make that a retype rather than an edit.
 *
 * Once one is taken the rest stand down to a single ticked line. On a phone
 * the fields being filled are below the fold, so a row that sat there looking
 * untouched read as a tap that had not registered, and the next thing a member
 * does is tap it again.
 */
const SavedAddressChips = ({ addresses, onPick, current }: SavedAddressChipsProps) => {
  const [changing, setChanging] = useState(false);
  if (addresses.length === 0) return null;

  // Worked out from the form rather than remembered, so typing over the
  // address by hand brings the list back without anybody being told to.
  const taken = current ? (addresses.find((a) => sameDoor(a, current)) ?? null) : null;

  if (taken && !changing) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <span className={heading}>Saved</span>
        <span
          title={addressLine(taken)}
          className="flex items-center gap-1.5 border border-champagne-muted px-3 py-1.5 text-xs text-foreground"
        >
          <Check className="w-3 h-3 text-champagne" />
          {taken.label}
        </span>
        <button
          type="button"
          onClick={() => setChanging(true)}
          className="text-[10px] tracking-[0.2em] uppercase text-smoke hover:text-champagne transition-colors"
        >
          Change
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className={heading}>Saved</span>
      {addresses.map((a) => (
        <button
          key={a.id}
          type="button"
          onClick={() => {
            setChanging(false);
            onPick(a);
          }}
          title={addressLine(a)}
          className="flex items-center gap-1.5 border border-border hover:border-champagne-muted px-3 py-1.5 text-xs text-foreground transition-colors"
        >
          <Marker a={a} />
          {a.label}
        </button>
      ))}
    </div>
  );
};

export default SavedAddressChips;
