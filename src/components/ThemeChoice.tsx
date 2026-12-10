import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import { applyTheme, preferredTheme, rememberTheme, type AppTheme } from "@/lib/appTheme";

const OPTIONS: { key: AppTheme; label: string; Icon: typeof Sun }[] = [
  { key: "dark", label: "Black", Icon: Moon },
  { key: "light", label: "White", Icon: Sun },
];

/**
 * Black or white, chosen rather than flipped.
 *
 * Two labelled buttons instead of one that toggles, because a single button
 * has to say either where you are or where you are going and is read as the
 * other one about half the time. Here the one you are on is lit.
 */
export function ThemeChoice() {
  const [theme, setTheme] = useState<AppTheme>("dark");

  // The boot script in index.html has already painted the right one. This only
  // catches up the component's own idea of it, so the lit button is correct
  useEffect(() => setTheme(preferredTheme()), []);

  const choose = (next: AppTheme) => {
    setTheme(next);
    applyTheme(next);
    rememberTheme(next);
  };

  return (
    <div>
      <p className="text-smoke text-xs tracking-[0.2em] uppercase mb-3 text-left">
        Appearance
      </p>
      <div className="flex gap-3" role="group" aria-label="Appearance">
        {OPTIONS.map(({ key, label, Icon }) => {
          const on = theme === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => choose(key)}
              aria-pressed={on}
              className={`flex-1 flex items-center justify-center gap-2 border py-3 text-xs tracking-[0.2em] uppercase transition-colors ${
                on
                  ? "border-champagne text-champagne"
                  : "border-border text-smoke hover:text-foreground"
              }`}
            >
              <Icon className="w-4 h-4" />
              {label}
            </button>
          );
        })}
      </div>
      <p className="text-smoke text-xs font-light leading-relaxed mt-3 text-left">
        This device only, so your phone and your iPad can differ.
      </p>
    </div>
  );
}
