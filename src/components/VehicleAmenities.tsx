import { Armchair, Gamepad2, Satellite, Tv, Wine, type LucideIcon } from "lucide-react";
import type { Amenity, AmenityIcon } from "@/data/vehicles";
import { cn } from "@/lib/utils";

const ICONS: Record<AmenityIcon, LucideIcon> = {
  satellite: Satellite,
  console: Gamepad2,
  screen: Tv,
  seats: Armchair,
  bar: Wine,
};

interface Props {
  amenities?: Amenity[];
  /** How many to draw. The rest stay on the car's own page. */
  limit?: number;
  /** Set the label beside the icon rather than leaving it to hover */
  labelled?: boolean;
  /** Icon size, for a booking card where the strip has to stay out of the way */
  size?: "sm" | "md";
  className?: string;
}

/**
 * The few things in the car, as icons.
 *
 * Deliberately quiet: one colour, no boxes, no badges. It is there to be
 * noticed on the second look rather than the first, which is why a car with
 * nothing unusual in it draws nothing at all instead of a row of blanks.
 *
 * The icon is never the only telling. Each one carries its full wording for
 * a screen reader and on hover, because an armchair glyph does not say
 * "massage seats" to anybody who has not already been told.
 */
const VehicleAmenities = ({ amenities, limit, labelled, size = "md", className }: Props) => {
  if (!amenities?.length) return null;
  const shown = limit ? amenities.slice(0, limit) : amenities;
  const box = size === "sm" ? "w-3 h-3" : "w-3.5 h-3.5";

  return (
    <ul
      className={cn(
        "flex items-center",
        labelled ? "flex-wrap gap-x-6 gap-y-3" : "gap-2.5",
        className,
      )}
    >
      {shown.map(({ icon, label }) => {
        const Icon = ICONS[icon];
        return (
          <li key={label} className="flex items-center gap-2" title={label}>
            <Icon className={cn(box, "shrink-0")} strokeWidth={1.25} aria-hidden="true" />
            <span className={labelled ? "text-[11px] tracking-[0.15em] uppercase" : "sr-only"}>
              {label}
            </span>
          </li>
        );
      })}
    </ul>
  );
};

export default VehicleAmenities;
