import { useEffect, useState } from "react";
import apexiaLogo from "@/assets/apexia-logo.svg";
import { keepScreenAwake } from "@/lib/whereAmI";
import { boardType } from "@/lib/nameboard";

interface NameboardProps {
  /** The passenger, as the office wrote them down */
  name: string;
  onClose: () => void;
}

/**
 * The board held up in arrivals.
 *
 * Nothing on it but the mark and the name, because it is read across a hall
 * by somebody walking towards it with luggage. Black is the way round the
 * mark is drawn for; white carries further under airport lighting, which is
 * why it is one tap away rather than a setting somewhere.
 *
 * The screen is held awake for as long as it is up. A phone that dims while
 * being held above a barrier is the whole point of the thing lost.
 */
const Nameboard = ({ name, onClose }: NameboardProps) => {
  const [dark, setDark] = useState(true);

  useEffect(() => keepScreenAwake(), []);

  const ink = dark ? "#ffffff" : "#000000";
  const quiet = dark ? "rgba(255,255,255,0.45)" : "rgba(0,0,0,0.45)";
  const shown = name.trim() || "Apexia VIP";

  return (
    <div
      role="dialog"
      aria-label="Nameboard"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center"
      style={{ backgroundColor: dark ? "#000000" : "#ffffff" }}
    >
      <img
        src={apexiaLogo}
        alt="Apexia VIP"
        className="w-[44vw] max-w-[380px] mb-[5vh]"
        /* The mark is drawn in silver for a dark ground, so on white it is
           shown as the solid shape a printed board would use */
        style={dark ? undefined : { filter: "brightness(0)", opacity: 0.88 }}
      />
      <p
        className="px-6 text-center font-display font-light tracking-wide break-words"
        style={{
          color: ink,
          lineHeight: 1.05,
          fontSize: boardType(shown),
        }}
      >
        {shown}
      </p>

      <div
        className="absolute inset-x-0 bottom-0 flex items-center justify-between px-6"
        style={{ paddingBottom: "max(1.25rem, env(safe-area-inset-bottom))" }}
      >
        <button
          type="button"
          onClick={() => setDark((d) => !d)}
          className="text-[11px] tracking-[0.2em] uppercase py-2 pr-6"
          style={{ color: quiet }}
        >
          {dark ? "Show white" : "Show black"}
        </button>
        <button
          type="button"
          onClick={onClose}
          className="text-[11px] tracking-[0.2em] uppercase py-2 pl-6"
          style={{ color: quiet }}
        >
          Done
        </button>
      </div>
    </div>
  );
};

export default Nameboard;
