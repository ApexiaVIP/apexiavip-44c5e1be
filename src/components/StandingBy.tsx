import { useState } from "react";
import { Loader2, NotebookPen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/**
 * What the usual standby errands are.
 *
 * Faz, 2 January: "It could be a car wash, it could be picking things up, it
 * could be going to cash and carries, it could be anything." A blank box in a
 * moving car tends to stay blank, so his own examples are the buttons and the
 * box underneath is for the rest of "anything".
 */
export const STANDBY_ERRANDS = [
  "Car wash",
  "Fuelling up",
  "Cash and carry",
  "At the workshop",
  "Collection or delivery",
  "On a break",
] as const;

/** The longest note the function will keep. Concourse holds the same figure. */
const MOST = 80;

/**
 * A chauffeur with no job, saying what he is doing.
 *
 * Faz, 2 January: "Sometimes we have drivers on standby, and they have no
 * jobs. Should we have something where they have a comments box or a standby,
 * and they click and they just type in where they're going?"
 *
 * The office's Live screen already drew him on the map and already called him
 * standing by. The one thing it could not say is what he was standing by
 * doing, so the desk rang round to ask. One tap is that call.
 *
 * It disappears the moment a job is under way, and the note goes with it: a
 * man driving a passenger is not at the car wash, and a screen that says he
 * is would be worse than one that says nothing.
 */
const StandingBy = ({
  doing,
  saidAt,
  pending,
  onSay,
}: {
  doing: string | null;
  /** The time he said it, already in words. Null when he has said nothing. */
  saidAt: string | null;
  pending: boolean;
  onSay: (doing: string) => void;
}) => {
  const [typed, setTyped] = useState("");
  // Changing a note he has already left is deliberate rather than one stray
  // tap, because the office is reading the old one in the meantime.
  const [changing, setChanging] = useState(false);

  const say = (what: string) => {
    setTyped("");
    setChanging(false);
    onSay(what);
  };

  if (doing && !changing) {
    return (
      <div className="border border-border p-4 space-y-3">
        <p className="text-[10px] tracking-[0.2em] uppercase text-smoke flex items-center gap-2">
          <NotebookPen className="w-3.5 h-3.5 text-champagne" />
          The office can see
        </p>
        <p className="text-foreground text-lg font-light">
          {doing}
          {saidAt && <span className="text-smoke text-xs"> · since {saidAt}</span>}
        </p>
        <div className="flex items-center gap-4">
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              setTyped(doing);
              setChanging(true);
            }}
            className="text-[10px] tracking-[0.2em] uppercase text-champagne disabled:opacity-40"
          >
            Change it
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => say("")}
            className="text-[10px] tracking-[0.2em] uppercase text-smoke disabled:opacity-40"
          >
            Finished
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="border border-border p-4 space-y-4">
      <div>
        <p className="text-[10px] tracking-[0.2em] uppercase text-smoke flex items-center gap-2">
          <NotebookPen className="w-3.5 h-3.5 text-champagne" />
          What are you doing?
        </p>
        <p className="text-smoke text-xs mt-2 leading-relaxed">
          Nothing is booked on you. One tap saves the office ringing to ask, and it
          clears itself the moment a job starts.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {STANDBY_ERRANDS.map((errand) => (
          <button
            key={errand}
            type="button"
            disabled={pending}
            onClick={() => say(errand)}
            className="border border-border/60 px-3 py-2 text-xs text-foreground hover:border-champagne transition-colors disabled:opacity-40"
          >
            {errand}
          </button>
        ))}
      </div>

      <div className="flex items-center gap-2">
        <Input
          value={typed}
          maxLength={MOST}
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && typed.trim()) {
              e.preventDefault();
              say(typed.trim());
            }
          }}
          placeholder="Or say where you are going"
          aria-label="What you are doing"
          className="rounded-none"
        />
        <Button
          disabled={pending || !typed.trim()}
          onClick={() => say(typed.trim())}
          className="rounded-none h-10 px-4 text-[10px] tracking-[0.2em] uppercase font-light shrink-0"
        >
          {pending ? <Loader2 className="w-4 h-4 animate-spin" /> : "Tell them"}
        </Button>
      </div>

      {/* Changing one he has already left. The way back, so a tap on "Change
          it" is not a one way door that loses the note he had. */}
      {changing && (
        <button
          type="button"
          onClick={() => {
            setTyped("");
            setChanging(false);
          }}
          className="text-[10px] tracking-[0.2em] uppercase text-smoke"
        >
          Leave it as it is
        </button>
      )}
    </div>
  );
};

export default StandingBy;
