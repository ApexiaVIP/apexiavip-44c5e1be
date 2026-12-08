import { PLACE_GROUPS, findNamedPlace, type NamedPlace } from "@/lib/namedPlaces";

interface PlacesWeUseProps {
  onPick: (place: NamedPlace) => void;
  disabled?: boolean;
}

/**
 * The places this firm goes to often, offered by name.
 *
 * A native list rather than a styled one, because on a phone it opens as the
 * system picker, which handles thirty entries far better than anything drawn
 * in the page. It is also how the corporate desk already offers addresses.
 */
const PlacesWeUse = ({ onPick, disabled }: PlacesWeUseProps) => (
  <select
    value=""
    aria-label="Places we use often"
    disabled={disabled}
    onChange={(e) => {
      const place = findNamedPlace(e.target.value);
      e.target.value = "";
      if (place) onPick(place);
    }}
    className="w-full h-11 bg-transparent border border-border focus:border-champagne-muted rounded-none px-3 text-sm text-foreground outline-none disabled:opacity-50"
  >
    <option value="">Airports, hotels and grounds we use…</option>
    {PLACE_GROUPS.map((g) => (
      <optgroup key={g.label} label={g.label}>
        {g.places.map((p) => (
          <option key={p.name} value={p.name}>
            {p.name}
          </option>
        ))}
      </optgroup>
    ))}
  </select>
);

export default PlacesWeUse;
