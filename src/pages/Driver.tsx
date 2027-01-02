import { useEffect, useRef, useState } from "react";
import {
  destinationQuery,
  nextDestination,
  wazeAppLink,
  wazeLink,
  type Place,
} from "@/lib/navigation";
import { makeArrival } from "@/lib/arrival";
import { handOffTo } from "@/lib/handOff";
import { findDoor } from "@/lib/findDoor";
import { survivesBackground } from "@/lib/positionSource";
import { Link, Navigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import {
  Loader2,
  MapPin,
  ArrowRight,
  Clock,
  UserMinus,
  UserPlus,
  Car,
  CheckCheck,
  PauseCircle,
  Navigation,
  Flag,
  UserX,
  Sun,
  IdCard,
  ChevronDown,
  Bell,
  BellOff,
} from "lucide-react";
import Header from "@/components/Header";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/hooks/use-toast";
import { isInstalledApp } from "@/lib/appLinks";
import { pushState, turnOffPush, turnOnPush, type PushState } from "@/lib/push";
import { currentPlace, followPosition, justPosition, keepScreenAwake } from "@/lib/whereAmI";
import DriveScreen from "@/components/DriveScreen";
import Nameboard from "@/components/Nameboard";
import { wakeVoice } from "@/lib/navVoice";
import { STANDING_BY_EVERY_MS, byDay, hasBeenAboard, isFinished, seatsNeeded, splitJobs, whereShort, withinSpan, type Span } from "@/lib/driverQueue";
import { releaseLine } from "@/lib/release";
import { canSayWhere, destinationNow, placeFrom } from "@/lib/asDirected";
import DestinationBox from "@/components/DestinationBox";
import MonthHours from "@/components/MonthHours";
import StandingBy from "@/components/StandingBy";
import type { PlaceSuggestion } from "@/lib/mfa";
import { DriverPaperwork } from "@/components/driver/DriverPaperwork";

type Step = "en_route" | "arrived" | "pob" | "waiting" | "clear" | "no_show";

/**
 * Whether a board is still any use.
 *
 * Until somebody is in the car it is the thing being looked for across the
 * hall. Once they are aboard, or the job is done, it is clutter on the only
 * screen the chauffeur has.
 */
const wantsBoard = (status: string | null | undefined) =>
  status !== "pob" && !isFinished(status);

/** Matches the window the server allows; after this the office has the job. */
const UNDO_CLEAR_MINUTES = 30;

/** The job, start to finish, as the chauffeur's screen walks through it. */
const RAIL = [
  { kind: "en_route", label: "En route" },
  { kind: "arrived", label: "Arrived" },
  { kind: "pob", label: "On board" },
  { kind: "clear", label: "Clear" },
] as const;

interface Job {
  reference: string;
  name: string;
  vehicle: string;
  collection_at: string | null;
  travel_date: string;
  pickup: { line1?: string; town?: string; postcode?: string } | null;
  dropoff: { line1?: string; town?: string; postcode?: string } | null;
  journey_type: string | null;
  as_directed_hours: number | null;
  notes: string | null;
  children: { age: number }[] | null;
  /** Seats the office has asked for, which the chauffeur fits before setting off. */
  child_seats: number | null;
  booster_seats: number | null;
  passengers: number | null;
  /** Hold luggage. Only member bookings carry a real count: the desk form
      does not ask, so a corporate journey always stores zero. */
  bags: number | null;
  corporate: string | null;
  driver_status: Step | null;
  driver_status_at: string | null;
  /** Set once the office has been sent this job, after which it cannot be undone */
  job_report_sent_at: string | null;
  dispatchStatus: string | null;
  vehicleRegistration: string;
  /** When the office called them on, if it has. */
  called_on_2h_at?: string | null;
  called_on_1h_at?: string | null;
  /** What they answered, and when, if they have. */
  chauffeur_ack_at?: string | null;
  chauffeur_ack?: string | null;
  /** accepted or declined, once the chauffeur has answered. */
  driver_response?: string | null;
}

interface Waypoint {
  id: string;
  booking_reference: string;
  kind: Step | "set_down" | "collected" | "note" | "destination";
  place: string;
  note: string;
  recorded_at: string;
}

/**
 * The signal went, rather than the server saying no.
 *
 * Worth telling apart: a tunnel is worth waiting out, and being told a job
 * is not yours never will be. Every press a chauffeur makes is a live call,
 * and the Etihad car park and the airport tunnel are both places he presses
 * Arrived.
 */
class NoSignal extends Error {}

const callDriver = async (body: Record<string, unknown>) => {
  const { data, error } = await supabase.functions.invoke("driver", { body });
  if (error) {
    let message = "Something went wrong";
    const ctx = (error as { context?: Response }).context;
    // No response at all means the request never arrived
    if (!ctx) throw new NoSignal("No signal just now. Still trying.");
    try {
      const parsed = await ctx.json();
      if (parsed?.error) message = parsed.error;
    } catch {
      /* keep the fallback */
    }
    throw new Error(message);
  }
  if (data?.error) throw new Error(data.error);
  // The Android app is the website wrapped, so it updates the moment the site
  // does, while the function behind it waits on a deploy. An older function
  // does not recognise a newer action and quietly answers with the day
  // instead, which let a chauffeur watch a note save and vanish. Only the
  // day itself comes back carrying jobs.
  if (body.action && body.action !== "today" && data && "jobs" in data) {
    throw new Error("Not saved. The app is ahead of the office system, tell them.");
  }
  return data;
};

const ukTime = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleTimeString("en-GB", {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Europe/London",
      })
    : "";

const ukDay = (iso: string | null) =>
  new Date(iso ?? Date.now()).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "Europe/London",
  });

/** Whether a job is on today, in London rather than wherever the phone thinks it is. */
export const isToday = (iso: string | null) =>
  !!iso &&
  new Date(iso).toLocaleDateString("en-GB", { timeZone: "Europe/London" }) ===
    new Date().toLocaleDateString("en-GB", { timeZone: "Europe/London" });

/**
 * When a job is, said the way a chauffeur needs to hear it.
 *
 * The screens showed the time and nothing else. That is fine on the morning
 * itself and useless any other time, and the day's list has no end date on
 * it, so a job three weeks out sits in "still to come" reading "14:30" with
 * nothing to say which day. A chauffeur looking at that cannot tell whether
 * he is driving this afternoon or a week on Thursday, which is exactly what
 * the office was told this week.
 *
 * Today stays bare, because adding "Wed 30 Dec" to every line of a day a
 * chauffeur is already standing in is noise that hides the one line that is
 * not today.
 */
export const ukWhen = (iso: string | null) =>
  isToday(iso) ? ukTime(iso) : `${ukDay(iso)} ${ukTime(iso)}`;

const addressLine = (a: Job["pickup"]) => [a?.line1, a?.town].filter(Boolean).join(", ") || "";

/**
 * What is coming, for a chauffeur who is not working yet. Deliberately not a
 * Job: it has no status and no reference to press, so nothing on this screen
 * can turn reading the week ahead into working it off the clock.
 */
interface DiaryEntry {
  reference: string;
  name: string | null;
  vehicle: string | null;
  collection_at: string | null;
  pickup: Job["pickup"];
  dropoff: Job["dropoff"];
  journey_type: string | null;
  as_directed_hours: number | null;
  notes: string | null;
  passengers: number | null;
  bags: number | null;
}

/**
 * The week ahead, for a chauffeur who has not signed on yet.
 *
 * The rule this exists to keep: there is nothing here to press. A chauffeur
 * reading Saturday's airport run on a Monday must not be able to start it,
 * because the shift clock is the timesheet and a job worked off it is hours
 * nobody is paid for. Exported so that rule can be asserted rather than
 * trusted.
 */
export const WeekAhead = ({ diary }: { diary: DiaryEntry[] }) => {
  if (diary.length === 0) return null;
  return (
    <div className="text-left border-t border-border pt-6 space-y-4">
      <p className="text-[10px] tracking-[0.2em] uppercase text-smoke">Your week ahead</p>
      {diary.map((d) => (
        <div key={d.reference} className="border-l border-champagne-muted pl-3 space-y-0.5">
          <p className="text-champagne text-sm font-mono">
            {ukDay(d.collection_at)} · {ukTime(d.collection_at)}
          </p>
          <p className="text-foreground text-sm font-light">
            {d.name || "Passenger"}
            <span className="text-smoke">
              {d.vehicle ? ` · ${d.vehicle}` : ""}
              {d.passengers ? ` · ${d.passengers} up` : ""}
              {d.bags ? ` · ${d.bags} bag${d.bags === 1 ? "" : "s"}` : ""}
            </span>
          </p>
          <p className="text-smoke text-xs leading-relaxed">
            {addressLine(d.pickup)}
            {d.journey_type === "hourly"
              ? ` · as directed, ${d.as_directed_hours ?? 0} hours`
              : addressLine(d.dropoff)
                ? ` to ${addressLine(d.dropoff)}`
                : ""}
          </p>
          {d.notes && (
            <p className="text-note text-xs leading-relaxed whitespace-pre-wrap">{d.notes}</p>
          )}
        </div>
      ))}
      <p className="text-smoke text-[11px] leading-relaxed">
        Sign on when you start, and the job you are working appears here.
      </p>
    </div>
  );
};

/**
 * Job alerts on this phone.
 *
 * Shown in both states, on duty and off, because the whole point is to be
 * told about tomorrow's work before tomorrow. It is deliberately a button and
 * not something that happens on load: a browser will not give a subscription
 * without the person agreeing, and asking unprompted is how people refuse
 * for good.
 */
const JobAlerts = () => {
  const [state, setState] = useState<PushState | "working">("off");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let live = true;
    void pushState().then((s) => {
      if (live) {
        setState(s);
        setReady(true);
      }
    });
    return () => {
      live = false;
    };
  }, []);

  if (!ready || state === "unsupported") return null;

  const turnOn = async () => {
    setState("working");
    try {
      const { key, available } = await callDriver({ action: "push_key" });
      if (!available || typeof key !== "string") {
        throw new Error("The office has not switched alerts on yet");
      }
      const phone = await turnOnPush(key);
      await callDriver({ action: "push_on", ...phone });
      setState("on");
    } catch (err) {
      setState(await pushState());
      toast({
        title: "Alerts not on",
        description: err instanceof Error ? err.message : "Try again",
        variant: "destructive",
      });
      return;
    }
    /*
     * Proof rather than a promise, and kept apart from turning them on.
     *
     * A chauffeur told that alerts are on, who then hears nothing for a week,
     * has no way of knowing which of the two happened. So one arrives now. If
     * it does not, alerts are still genuinely on and that is what he is told:
     * saying "not on" at this point would be the one thing that is untrue.
     */
    try {
      await callDriver({ action: "push_test" });
    } catch (err) {
      toast({
        title: "Alerts are on",
        description:
          err instanceof Error
            ? `The test did not arrive: ${err.message}`
            : "The test did not arrive",
      });
    }
  };

  const turnOff = async () => {
    setState("working");
    try {
      const endpoint = await turnOffPush();
      if (endpoint) await callDriver({ action: "push_off", endpoint });
      setState("off");
    } catch {
      setState(await pushState());
      toast({ title: "Not saved", description: "Try again", variant: "destructive" });
    }
  };

  if (state === "blocked") {
    return (
      <div className="border border-border/60 px-3 py-2.5 flex items-start gap-2.5">
        <BellOff className="w-3.5 h-3.5 text-smoke flex-none mt-0.5" strokeWidth={1.5} />
        <p className="text-smoke text-[11px] leading-relaxed">
          Job alerts are blocked on this phone. Turn notifications on for Apexia VIP in your
          phone settings, then come back here.
        </p>
      </div>
    );
  }

  if (state === "on") {
    return (
      <div className="border border-border/60 px-3 py-2.5 flex items-center gap-2.5">
        <Bell className="w-3.5 h-3.5 text-champagne flex-none" strokeWidth={1.5} />
        <p className="text-smoke text-[11px]">Job alerts on for this phone</p>
        <button
          type="button"
          onClick={() => void turnOff()}
          className="ml-auto text-smoke hover:text-foreground transition-colors text-[10px] tracking-[0.2em] uppercase"
        >
          Turn off
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      disabled={state === "working"}
      onClick={() => void turnOn()}
      className="w-full border border-champagne/40 px-3 py-3 flex items-center gap-2.5 text-left hover:border-champagne transition-colors disabled:opacity-60"
    >
      {state === "working" ? (
        <Loader2 className="w-3.5 h-3.5 text-champagne flex-none animate-spin" />
      ) : (
        <Bell className="w-3.5 h-3.5 text-champagne flex-none" strokeWidth={1.5} />
      )}
      <span className="text-foreground text-xs">
        Turn on job alerts
        <span className="block text-smoke text-[11px] font-light">
          Be told when a job lands, without opening the app
        </span>
      </span>
    </button>
  );
};

const stepLabel: Record<string, string> = {
  en_route: "En route",
  arrived: "Arrived",
  pob: "Passenger on board",
  waiting: "Waiting",
  clear: "Cleared",
  no_show: "Nobody turned up",
  set_down: "Set down",
  collected: "Collected",
  note: "Note",
  destination: "Destination given",
};

/** Where a job has got to, in the chauffeur's own words. */
const whereItIs = (status: Step | null) =>
  status ? stepLabel[status] : "Not started";

/**
 * One tap from the job to driving it.
 *
 * The app does the navigating itself, and it is the only way out of this row
 * on purpose. Handing over to Waze put this app to sleep, and a sleeping app
 * reports no positions, so the passenger watched a car that never moved for
 * the whole journey. There is nothing here to tempt a chauffeur out of the
 * app on a job that is going fine.
 *
 * Where it heads follows the job: the collection until the passenger is
 * aboard, the destination afterwards.
 */
export function NavigateRow({
  job,
  asDirected,
  chosen,
  onDrive,
}: {
  job: Job;
  asDirected: boolean;
  /** On an hourly hire, where the passenger has asked to go. */
  chosen?: { line1?: string; town?: string; postcode?: string } | null;
  onDrive?: (what: "pickup" | "dropoff") => void;
}) {
  const heading = nextDestination(
    { pickup: job.pickup, dropoff: job.dropoff, as_directed: asDirected },
    job.driver_status,
    chosen ?? undefined
  );
  const place = heading?.place ?? null;
  /** Waze is only offered where the car keeps reporting without us. */
  const handOff = survivesBackground();

  /**
   * The door, worked out once so the Waze link can carry it.
   *
   * Looked up here rather than on the tap, because a chauffeur pressing a
   * button wants Waze, not a spinner. If it has not come back yet the link
   * falls back to the address, which is what Waze would have done anyway.
   */
  const [door, setDoor] = useState<{ lat: number; lng: number } | null>(null);
  useEffect(() => {
    if (!place || !handOff) {
      setDoor(null);
      return;
    }
    let dropped = false;
    void findDoor(place).then((found) => {
      if (!dropped) setDoor(found);
    });
    return () => {
      dropped = true;
    };
    // The place is identified by the address it resolves to
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [destinationQuery(place)]);

  /** Calls off the web fallback if this screen goes away mid hand off. */
  const leaving = useRef<(() => void) | null>(null);
  useEffect(() => () => leaving.current?.(), []);

  const query = destinationQuery(place);
  if (!heading || !query) return null;

  const goingToPickup = heading.what === "pickup";
  const waze = handOff ? wazeLink(door, place) : null;

  return (
    <div className="space-y-2">
      {/* A bare "Drive" read as a step still to do, so it now says where it
          is taking them. The caption said the same thing above the button,
          which is why it is only there when there is no button */}
      {!onDrive && (
        <p className="text-[10px] tracking-[0.15em] uppercase text-smoke">
          {goingToPickup ? "Drive to the collection" : "Drive to the destination"}
        </p>
      )}
      {waze ? (
        <>
          {/* Waze is the way out of this screen now. The app's own navigation
              held the big button for as long as leaving put the app to sleep
              and the passenger watched a car that never moved. That is fixed,
              and chauffeurs drive by Waze: a prominent alternative only keeps
              them somewhere nobody wants them. */}
          <Button
            asChild
            className="w-full h-16 rounded-none text-sm tracking-[0.12em] uppercase font-light"
          >
            <a
              href={waze}
              target="_blank"
              rel="noreferrer"
              onClick={(event) => {
                // The https link in href opens Waze but arrives without the
                // destination, so the app's own scheme is tried first and the
                // href is only the fallback
                const app = wazeAppLink(door, place);
                if (!app) return;
                event.preventDefault();
                leaving.current?.();
                leaving.current = handOffTo(app, waze);
              }}
            >
              <Navigation className="mr-2 h-4 w-4 flex-none" />
              {goingToPickup ? "Open Waze to pick up" : "Open Waze to destination"}
            </a>
          </Button>
          {/* Said plainly, because the chauffeurs were told for months that
              leaving the app stopped the passenger seeing them. It did. It
              does not now, and they have no way of knowing that unless the
              screen says so. */}
          <p className="text-[10px] font-light tracking-[0.1em] text-smoke">
            Your passenger still sees the car while you are in Waze.
          </p>
          {/* Kept, quietly. Waze is not installed on every phone and a job
              still has to be drivable when it is missing. */}
          {onDrive && (
            <button
              onClick={() => onDrive(heading.what)}
              className="w-full pt-1 text-[10px] font-light uppercase tracking-[0.12em]
                         text-smoke/60 underline underline-offset-4"
            >
              Use the app's own navigation
            </button>
          )}
        </>
      ) : (
        onDrive && (
          <Button
            onClick={() => onDrive(heading.what)}
            className="w-full h-16 rounded-none text-sm tracking-[0.12em] uppercase font-light"
          >
            <Navigation className="w-4 h-4 mr-2 flex-none" />
            {goingToPickup ? "Drive to pick up" : "Drive to destination"}
          </Button>
        )
      )}
    </div>
  );
}

const Driver = () => {
  const { user, profile, mfaVerified, mfaResolved, loading, isAdmin } = useAuth();
  const queryClient = useQueryClient();
  const [waitFor, setWaitFor] = useState<string | null>(null);
  const [driveFor, setDriveFor] = useState<{ reference: string; what: "pickup" | "dropoff" } | null>(
    null
  );
  /** Which job's destination box is open, on an hourly hire. */
  const [naming, setNaming] = useState<string | null>(null);
  /** The passenger whose board is being held up, if one is */
  const [board, setBoard] = useState<string | null>(null);
  /**
   * How long the drive has left, as our own navigation sees it.
   *
   * Null whenever that navigation is not the thing on screen, which is most
   * of the time now the drive can be handed to Waze, so it is only the first
   * answer rather than the only one.
   */
  const etaSeconds = useRef<number | null>(null);
  /** The same question asked of the router, for when it is. */
  const arrival = useRef(makeArrival());
  const [clearFor, setClearFor] = useState<string | null>(null);
  const [clearNotes, setClearNotes] = useState("");
  /** The job a chauffeur is about to report as a no show, and why. */
  const [noShowFor, setNoShowFor] = useState<string | null>(null);
  const [noShowWhy, setNoShowWhy] = useState("");
  const [waitPlace, setWaitPlace] = useState("");
  const [waitFix, setWaitFix] = useState<{ lat?: number; lng?: number }>({});
  const [locating, setLocating] = useState(false);
  const [showEarlier, setShowEarlier] = useState(false);
  /* Which job still to come the chauffeur has opened to read. One at a time,
     and never with anything on it to press: this is the week ahead, not work. */
  const [reading, setReading] = useState("");
  /* How far ahead he is looking. Faz asked on 31 December for the same today,
     this week and this month the office has. Today is the section above this
     one, so these narrow what is still to come. A week to begin with: a
     chauffeur opening the app wants to know about tomorrow, not about March. */
  const [span, setSpan] = useState<Span>("week");
  /** A note being written, and a note being changed. */
  const [noteText, setNoteText] = useState("");
  /** The job a chauffeur is in the middle of turning down, and why. */
  const [decliningFor, setDecliningFor] = useState("");
  const [declineReason, setDeclineReason] = useState("");
  const [editingNote, setEditingNote] = useState<{ id: string; text: string } | null>(null);
  /** Why the passenger's map has stopped moving, when it has. */
  const [notReporting, setNotReporting] = useState<string | null>(null);
  // Jobs cleared in this session. A refresh that has not caught up yet must
  // never put a finished job back in the chauffeur's hands.
  const [clearedHere, setClearedHere] = useState<string[]>([]);

  const { data, isLoading } = useQuery({
    queryKey: ["driver-day"],
    queryFn: () => callDriver({ action: "today" }),
    enabled: !!user && mfaVerified,
    refetchInterval: 60_000,
    // A job must never blink out of existence while the screen refreshes
    placeholderData: keepPreviousData,
  });

  const act = useMutation({
    mutationFn: (body: Record<string, unknown>) => callDriver(body),
    // A press that failed for want of signal is kept and tried again rather
    // than thrown away with an apology. This is not working offline, which
    // is a larger piece of work: it is a tunnel being ridden out.
    retry: (count, err) => err instanceof NoSignal && count < 5,
    retryDelay: (count) => Math.min(2000 * 2 ** count, 20000),
    // Show the next step straight away; the refetch only confirms it
    onMutate: async (body) => {
      if (body.action !== "progress") return;
      await queryClient.cancelQueries({ queryKey: ["driver-day"] });
      const previous = queryClient.getQueryData(["driver-day"]);
      queryClient.setQueryData(["driver-day"], (old: { jobs?: Job[] } | undefined) => {
        if (!old?.jobs) return old;
        return {
          ...old,
          jobs: old.jobs.map((j) =>
            j.reference === body.reference ? { ...j, driver_status: body.kind as Step } : j
          ),
        };
      });
      return { previous };
    },
    onSuccess: (_data, body) => {
      if (body.action === "progress" && isFinished(body.kind as string)) {
        setClearedHere((refs) =>
          refs.includes(body.reference as string) ? refs : [...refs, body.reference as string]
        );
      }
      if (body.action === "undo_clear") {
        setClearedHere((refs) => refs.filter((r) => r !== body.reference));
        toast({ title: "Taken back", description: "The job is back in your hands." });
      }
    },
    onError: (err: Error, _body, context) => {
      if (context?.previous) queryClient.setQueryData(["driver-day"], context.previous);
      toast({ title: "Not saved", description: err.message, variant: "destructive" });
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["driver-day"] }),
  });

  /**
   * The last registration Dispatch gave us for each job.
   *
   * The car came off a running job whenever a live lookup came back empty,
   * so a chauffeur halfway through a City job watched the registration
   * disappear off his own screen. Nothing had happened to the booking: we
   * simply had no answer that minute. The last one we were given is a truer
   * thing to show than nothing at all.
   */
  const seenReg = useRef<Record<string, string>>({});
  useEffect(() => {
    for (const job of (data?.jobs ?? []) as Job[]) {
      if (job.vehicleRegistration) seenReg.current[job.reference] = job.vehicleRegistration;
    }
  }, [data]);
  const regFor = (job: Job) => job.vehicleRegistration || seenReg.current[job.reference] || "";

  // One job in hand, the rest waiting, the finished ones out of the way. A job
  // cleared here stays cleared even if a refresh has not caught up.
  const { current, queue, done } = splitJobs((data?.jobs ?? []) as Job[], clearedHere);

  /*
   * What is still to come, narrowed to how far ahead he is looking, and
   * gathered under the day each one collects on.
   *
   * Faz's other idea was a calendar with the days that have jobs on them
   * highlighted. A month grid on a phone costs most of the screen to say what
   * a list of days says in a line each, so the days are the headings and a
   * day with nothing on it simply is not there.
   */
  const ahead = queue.filter((j) => withinSpan(j.collection_at, span));
  const aheadByDay = byDay(ahead);

  // While a job is actually running, the phone reports where the car is, so
  // the passenger sees it move instead of watching a pin that never changes.
  // Nothing is reported before the chauffeur sets off or after they clear.
  const reportingFor =
    current && current.driver_status && !isFinished(current.driver_status)
      ? current.reference
      : null;

  // Signed on, read here rather than further down, because the effect that
  // reports whereabouts runs before the screen works out what to draw
  const signedOnNow = !!data?.shift;

  /*
   * Whether the office can see where this chauffeur is.
   *
   * The first version of this failed silently. The phone refused to give a
   * position, nothing was sent, no error was raised, and the only sign of it
   * anywhere was an empty map in the office that said nothing about why. That
   * is the same fault as a screen saying nobody is signed on: quietly wrong
   * reads as an answer. A chauffeur with location switched off is not doing
   * anything wrong, but they are the only person who can fix it, so they are
   * the one who has to be told.
   */
  const [officeCannotSee, setOfficeCannotSee] = useState(false);
  /*
   * While signed on with nothing booked, say roughly where you are.
   *
   * The office opened the Live screen, saw an empty map and asked where
   * everybody was. Position was only ever sent while a job was running, so a
   * chauffeur standing by was invisible, which is exactly when the desk most
   * needs to know who is near a pickup.
   *
   * Every few minutes rather than continuously: the desk wants to know who
   * is in town, not to watch anybody drive. Nothing goes while a job is
   * running, because that reporting is already happening and is the better
   * fix. Nothing goes at all when signed off.
   */
  useEffect(() => {
    if (!signedOnNow || reportingFor) return;
    let stopped = false;

    const say = async () => {
      const where = await justPosition();
      if (stopped) return;
      if (!where) {
        setOfficeCannotSee(true);
        return;
      }
      setOfficeCannotSee(false);
      void supabase.functions.invoke("driver", {
        body: {
          action: "whereabouts",
          lat: where.lat,
          lng: where.lng,
          heading: where.heading,
        },
      });
    };

    void say();
    const every = window.setInterval(say, STANDING_BY_EVERY_MS);
    return () => {
      stopped = true;
      window.clearInterval(every);
    };
  }, [signedOnNow, reportingFor]);

  /**
   * Where the car is heading, read when a position goes out rather than when
   * the reporting started. A chauffeur who collects their passenger is
   * driving somewhere else from that moment, and so is one told somewhere
   * new on an hourly hire.
   */
  const aimingAt = useRef<Place>(null);
  const chosenNow = current
    ? destinationNow((data?.waypoints ?? []) as Waypoint[], current.reference)
    : null;
  const headingNow = current
    ? nextDestination(
        {
          pickup: current.pickup,
          dropoff: current.dropoff,
          as_directed: current.journey_type === "hourly",
        },
        current.driver_status,
        chosenNow ? placeFrom(chosenNow.place) : undefined
      )
    : null;
  useEffect(() => {
    aimingAt.current = headingNow?.place ?? null;
  });

  useEffect(() => {
    if (!reportingFor) return;
    // The phone suspends this app the moment it is locked or put away, and
    // the passenger's map then freezes until the job ends. Holding the screen
    // on keeps a mounted phone reporting for the whole journey.
    const releaseScreen = keepScreenAwake();
    const stopFollowing = followPosition(
      (lat, lng) => {
        void supabase.functions.invoke("driver", {
          body: {
            action: "position",
            reference: reportingFor,
            lat,
            lng,
            // What the chauffeur's own navigation is working to, where that
            // is what they are driving with. Where it is not, the same
            // question asked of the same router, so the passenger is never
            // left watching a car move with no arrival time above it
            etaSeconds: etaSeconds.current ?? arrival.current({ lat, lng }, aimingAt.current),
          },
        });
      },
      undefined,
      setNotReporting
    );
    return () => {
      stopFollowing();
      releaseScreen();
      setNotReporting(null);
    };
  }, [reportingFor]);

  if (loading || (user && !mfaResolved)) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-champagne" />
      </div>
    );
  }
  if (!user || !mfaVerified) return <Navigate to="/login" state={{ from: "/driver" }} replace />;
  if (profile && (profile as { is_driver?: boolean }).is_driver !== true) {
    return <Navigate to="/" replace />;
  }

  const shift = data?.shift as
    | {
        id: string;
        started_at: string;
        up_at: string | null;
        /* What he told the office he is doing with no job on. Faz, 2 January.
           Optional, because the function answers without it on a build that
           went out before the column did. */
        doing?: string | null;
        doing_at?: string | null;
      }
    | null
    | undefined;
  const allJobs = (data?.jobs ?? []) as Job[];
  const waypoints = (data?.waypoints ?? []) as Waypoint[];

  const onShift = !!shift;
  const diary = (data?.diary ?? []) as DiaryEntry[];
  /**
   * There is a job on this screen and it is not finished.
   *
   * What the screen is for, right now, and the signal for everything else on
   * it to get out of the way.
   */
  const onTheJob = !!current && !isFinished(current.driver_status);
  const next = queue[0] ?? null;

  const step = (job: Job, kind: Step, place = "", fix: { lat?: number; lng?: number } = {}) =>
    act.mutate({ action: "progress", reference: job.reference, kind, place, ...fix });

  /**
   * Jobs the office has put this chauffeur on and nobody has answered.
   *
   * Not only the job in hand. Work lands days ahead, and a chauffeur who can
   * only answer the one he is standing in front of cannot tell the office on
   * Monday that Thursday is no good, which is the whole point of asking.
   */
  const unanswered = allJobs.filter((j) => !j.driver_response && !j.driver_status);

  const respond = (job: Job, answer: "accept" | "decline") => {
    act.mutate({
      action: "respond",
      reference: job.reference,
      answer,
      note: answer === "decline" ? declineReason.trim() : "",
    });
    setDecliningFor("");
    setDeclineReason("");
  };

  /**
   * Start navigating a job.
   *
   * A chauffeur who has set off is en route, so the office is told without
   * anybody having to remember to press it first. The voice is woken here
   * because this tap is the gesture a phone wants before it will speak.
   */
  const startDrive = (job: Job, what: "pickup" | "dropoff") => {
    wakeVoice();
    if (onShift && !job.driver_status) step(job, "en_route");
    setDriveFor({ reference: job.reference, what });
  };

  /**
   * Move the job on from inside the drive.
   *
   * Marking the passenger aboard turns the drive round to the destination on
   * the spot, so the chauffeur never comes out of navigation between the two
   * halves of a job.
   */
  const advance = (job: Job, kind: "arrived" | "pob" | "waiting", place = "") => {
    step(job, kind, place);
    if (kind === "pob") setDriveFor({ reference: job.reference, what: "dropoff" });
    // Pulling up on an hourly hire ends the drive but not the job: the
    // passenger is inside, and the chauffeur waits for them
    if (kind === "waiting") setDriveFor(null);
  };

  /**
   * The passenger has said where they are going.
   *
   * Recorded before anything else, so the address is on the job whether or
   * not the chauffeur then navigates to it, and so accounts have every place
   * the car actually went.
   */
  const setDestination = async (job: Job, picked: PlaceSuggestion) => {
    const place = [picked.line1, picked.town, picked.postcode].filter(Boolean).join(", ");
    setNaming(null);
    try {
      await callDriver({ action: "destination", reference: job.reference, place });
    } catch (err) {
      toast({
        title: "Could not save that",
        description: err instanceof Error ? err.message : "Try again",
      });
      return;
    }
    await queryClient.invalidateQueries({ queryKey: ["driver-day"] });
  };

  /**
   * The car has pulled up where it was heading.
   *
   * Arriving to collect is one button. Setting down is not: the office needs
   * where it happened and anything to charge, so that lands on the clear form
   * with the job already open.
   */
  const reachedIt = (job: Job, what: "pickup" | "dropoff") => {
    setDriveFor(null);
    if (what === "pickup") {
      step(job, "arrived");
      return;
    }
    setClearFor(job.reference);
  };

  /** Fetch a position, then let the chauffeur correct it before it is saved. */
  const openWait = async (job: Job) => {
    setWaitFor(job.reference);
    setWaitPlace("");
    setWaitFix({});
    setLocating(true);
    const found = await currentPlace();
    setLocating(false);
    setWaitPlace(found.place);
    setWaitFix({ lat: found.lat, lng: found.lng });
    if (found.problem) {
      toast({ title: "Where are you?", description: found.problem });
    }
  };

  /** Clearing records where the car finished, and anything to be charged. */
  const confirmClear = async (job: Job) => {
    setLocating(true);
    const found = await currentPlace();
    setLocating(false);
    act.mutate({
      action: "progress",
      reference: job.reference,
      kind: "clear",
      place: found.place,
      note: clearNotes.trim(),
      ...(found.lat !== undefined ? { lat: found.lat, lng: found.lng } : {}),
    });
    setClearFor(null);
    setClearNotes("");
  };

  /**
   * Nobody came.
   *
   * The same shape as clearing, because to the car it is the same thing:
   * where it happened, anything worth saying, and the job is over. What is
   * different is that the office is told at once rather than reading it in a
   * report later, since a no show is a charge and a phone call to the client.
   */
  const confirmNoShow = async (job: Job) => {
    setLocating(true);
    const found = await currentPlace();
    setLocating(false);
    act.mutate({
      action: "progress",
      reference: job.reference,
      kind: "no_show",
      place: found.place,
      note: noShowWhy.trim(),
      ...(found.lat !== undefined ? { lat: found.lat, lng: found.lng } : {}),
    });
    setNoShowFor(null);
    setNoShowWhy("");
    toast({
      title: "The office knows",
      description: "They will deal with the client. The job is off your screen.",
    });
  };

  /** How long is left to take back a clear, in minutes. */
  const undoMinutesLeft = (job: Job) => {
    if (!job.driver_status_at || job.job_report_sent_at) return 0;
    const since = (Date.now() - Date.parse(job.driver_status_at)) / 60000;
    return Math.max(0, Math.ceil(UNDO_CLEAR_MINUTES - since));
  };

  /**
   * Where this job has got to, as four marks across the screen.
   *
   * The button below it is one button and always has been, which is right:
   * there is only ever one next thing. What was missing was any sense of
   * where that next thing sits in the job, so "En route" read the same at
   * the start of a run as "Clear" did at the end of one. The rail is read
   * without being looked at, which is the point in a moving car.
   */
  const stepRail = (job: Job) => {
    const status = job.driver_status ?? null;
    const reached =
      status === null
        ? -1
        : status === "waiting"
          // Waiting sits after the pickup, but only where there was one. With
          // nobody picked up it cannot mark On board as reached; the job is
          // still standing at the pickup.
          ? (wasAboard(job) ? 2 : 1)
          : RAIL.findIndex((s) => s.kind === status);

    return (
      <div className="flex items-stretch gap-1.5">
        {RAIL.map((mark, i) => {
          const done = i <= reached;
          const next = i === reached + 1;
          return (
            <div key={mark.kind} className="flex-1 space-y-1.5">
              <div
                className={`h-[3px] ${
                  done ? "bg-champagne" : next ? "bg-champagne/40" : "bg-border"
                }`}
              />
              <p
                className={`text-[9px] tracking-[0.12em] uppercase ${
                  done ? "text-champagne" : next ? "text-foreground" : "text-smoke/40"
                }`}
              >
                {status === "waiting" && i === 2 && wasAboard(job)
                  ? "Waiting"
                  : mark.label}
              </p>
            </div>
          );
        })}
      </div>
    );
  };

  const bigButtons = (job: Job) => {
    const busy = act.isPending || locating;
    const status = job.driver_status ?? null;
    // Nothing is pressable on a finished job, whatever else happens
    if (isFinished(status) || clearedHere.includes(job.reference)) return null;

    if (clearFor === job.reference) {
      return (
        <div className="space-y-3">
          <div className="space-y-1">
            <p className="text-foreground text-sm tracking-[0.15em] uppercase">
              Finish this job?
            </p>
            <p className="text-smoke text-xs">
              Anything to charge the passenger? Leave blank if nothing.
            </p>
          </div>
          <Textarea
            autoFocus
            value={clearNotes}
            onChange={(e) => setClearNotes(e.target.value)}
            placeholder="Blanket, refreshments, a meal, parking, waiting time. Leave blank if nothing."
            className="rounded-none text-base min-h-24"
            maxLength={500}
          />
          <div className="grid grid-cols-2 gap-3">
            <Button
              variant="outline"
              className="h-16 rounded-none tracking-[0.15em] uppercase"
              onClick={() => setClearFor(null)}
            >
              Back
            </Button>
            <Button
              disabled={busy}
              onClick={() => confirmClear(job)}
              className="h-16 rounded-none tracking-[0.15em] uppercase text-base"
            >
              {locating ? <Loader2 className="w-5 h-5 animate-spin" /> : "Finish job"}
            </Button>
          </div>
        </div>
      );
    }

    if (noShowFor === job.reference) {
      return (
        <div className="space-y-3">
          <div className="space-y-1">
            <p className="text-foreground text-sm tracking-[0.15em] uppercase">
              Nobody turned up?
            </p>
            <p className="text-smoke text-xs">
              Say what happened. The office reads this and deals with the client.
            </p>
          </div>
          <Textarea
            autoFocus
            value={noShowWhy}
            onChange={(e) => setNoShowWhy(e.target.value)}
            placeholder="e.g. Waited 25 minutes, no answer on the mobile. Or: client called it off at the door."
            className="rounded-none text-base min-h-24"
            maxLength={500}
          />
          <div className="grid grid-cols-2 gap-3">
            <Button
              variant="outline"
              className="h-16 rounded-none tracking-[0.15em] uppercase"
              onClick={() => setNoShowFor(null)}
            >
              Back
            </Button>
            <Button
              disabled={busy}
              onClick={() => confirmNoShow(job)}
              className="h-16 rounded-none tracking-[0.15em] uppercase text-base"
            >
              {locating ? <Loader2 className="w-5 h-5 animate-spin" /> : "Report no show"}
            </Button>
          </div>
        </div>
      );
    }

    if (waitFor === job.reference) {
      return (
        <div className="space-y-3">
          <p className="text-smoke text-xs tracking-[0.2em] uppercase">Where are you waiting?</p>
          <Input
            autoFocus
            value={waitPlace}
            onChange={(e) => setWaitPlace(e.target.value)}
            placeholder={locating ? "Finding you..." : "e.g. Spinningfields, M3 3AQ"}
            className="h-14 rounded-none text-base"
            maxLength={200}
          />
          <div className="grid grid-cols-2 gap-3">
            <Button
              variant="outline"
              className="h-16 rounded-none tracking-[0.15em] uppercase"
              onClick={() => setWaitFor(null)}
            >
              Cancel
            </Button>
            <Button
              disabled={busy}
              className="h-16 rounded-none tracking-[0.15em] uppercase text-base"
              onClick={() => {
                step(job, "waiting", waitPlace.trim(), waitFix);
                setWaitFor(null);
              }}
            >
              Start waiting
            </Button>
          </div>
        </div>
      );
    }

    // "Passenger back on board" is the longest label in the app and at full
    // tracking it ran off the right of the screen with the icon clipped on
    // the left. A long label is set tighter so every button reads whole.
    const primary = (label: string, kind: Step, Icon: typeof Car) => (
      <Button
        disabled={busy}
        onClick={() => step(job, kind)}
        className={`w-full h-24 rounded-none uppercase font-light px-3 whitespace-normal leading-tight ${
          label.length > 18 ? "text-base tracking-[0.1em]" : "text-xl tracking-[0.2em]"
        }`}
      >
        {busy ? (
          <Loader2 className="w-6 h-6 animate-spin" />
        ) : (
          <Icon className="w-6 h-6 mr-3 flex-none" />
        )}
        {label}
      </Button>
    );

    /*
     * No show sits under the step the chauffeur is actually on, set apart the
     * same way Clear is, because both end the job and neither should be the
     * easiest button to hit in a moving car.
     *
     * Offered right up until somebody is in the car, not only after Arrived.
     * The job that started all this was sitting at not started, and a
     * chauffeur who is told at the gate that nobody is coming should not have
     * to pretend to drive there before they can say so.
     */
    const withNoShow = (main: JSX.Element) => (
      <div className="space-y-3">
        {main}
        <div className="pt-4 mt-2 border-t border-border">
          <Button
            disabled={busy}
            variant="outline"
            onClick={() => {
              setNoShowWhy("");
              setNoShowFor(job.reference);
            }}
            className="w-full h-14 rounded-none text-sm tracking-[0.15em] uppercase font-light text-smoke"
          >
            <UserX className="w-4 h-4 mr-3 flex-none" />
            No show
          </Button>
        </div>
      </div>
    );

    if (status === null) return withNoShow(primary("En route", "en_route", Navigation));
    if (status === "en_route") return withNoShow(primary("Arrived", "arrived", MapPin));
    if (status === "arrived") return withNoShow(primary("Passenger on board", "pob", Car));

    // On board, or waiting for the passenger to come back
    return (
      <div className="space-y-3">
        {status === "waiting"
          ? primary(
              wasAboard(job) ? "Passenger back on board" : "Passenger on board",
              "pob",
              Car,
            )
          : (
            <Button
              disabled={busy}
              variant="outline"
              onClick={() => openWait(job)}
              className="w-full h-20 rounded-none text-lg tracking-[0.2em] uppercase font-light"
            >
              <PauseCircle className="w-5 h-5 mr-3" />
              Wait
            </Button>
          )}
        {/* Clear sat directly under the on-board button at the same size and
            was being caught by a thumb, which ends the job. It is now set
            apart, smaller and never the champagne button, so the one that
            finishes the job is never the easiest one to hit by accident */}
        <div className="pt-4 mt-2 border-t border-border">
          <Button
            disabled={busy}
            variant="outline"
            onClick={() => {
              setClearNotes("");
              setClearFor(job.reference);
            }}
            className="w-full h-14 rounded-none text-sm tracking-[0.15em] uppercase font-light text-smoke"
          >
            <Flag className="w-4 h-4 mr-3 flex-none" />
            Clear
          </Button>
        </div>
      </div>
    );
  };

  /**
   * Telling the office what he is doing with no job on. Faz, 2 January.
   *
   * An empty note clears it, which is how finishing at the car wash is said,
   * so the two cases are one call and the screen says which happened.
   */
  const sayDoing = (doing: string) => {
    act.mutate({ action: "standby", doing });
    toast(
      doing
        ? { title: "The office can see it", description: doing }
        : { title: "Cleared", description: "They know you are free again." },
    );
  };

  const sayUp = () => {
    act.mutate({ action: "shift_up" });
    toast({
      title: "The office knows you are up",
      description: "They will stop chasing.",
    });
  };

  const addNote = (job: Job) => {
    const note = noteText.trim();
    if (!note) return;
    setNoteText("");
    act.mutate({ action: "note", reference: job.reference, note });
  };

  const saveNote = () => {
    const edit = editingNote;
    if (!edit || !edit.text.trim()) return;
    setEditingNote(null);
    act.mutate({ action: "note_edit", id: edit.id, note: edit.text.trim() });
  };

  /** Where this hourly hire is heading, as last said by the passenger. */
  const named = (job: Job) => destinationNow(waypoints, job.reference);

  /**
   * Has this passenger been in the car yet?
   *
   * Faz, 2 January, with a photograph of the screen offering "Passenger back
   * on board" on a job where nobody had been picked up. The label was reading
   * the status alone: waiting meant the passenger had stepped out of a car
   * they were already in, because waiting can only be reached from on board.
   * His job was sitting in waiting with no pickup behind it, which should not
   * happen and is still being chased, but the label should not be the thing
   * that discovers it.
   */
  const wasAboard = (job: Job) => hasBeenAboard(waypoints, job.reference);

  const jobHead = (job: Job) => {
    const asDirected = job.journey_type === "hourly";
    return (
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <p className="font-mono text-champagne text-lg">{ukWhen(job.collection_at)}</p>
            <p className="text-foreground text-2xl font-light tracking-wide">
              {job.name || "Passenger"}
            </p>
            <p className="text-smoke text-xs mt-1">
              {job.vehicle}
              {regFor(job) ? ` · ${regFor(job)}` : ""}
              {job.passengers ? ` · ${job.passengers} up` : ""}
              {job.bags ? ` · ${job.bags} bag${job.bags === 1 ? "" : "s"}` : ""}
            </p>
          </div>
          <span className="text-[10px] tracking-[0.15em] uppercase border border-champagne-muted text-champagne px-2 py-1">
            {whereItIs(job.driver_status)}
          </span>
        </div>

        <div className="text-sm text-smoke space-y-1">
          <p className="flex items-start gap-2">
            <MapPin className="w-4 h-4 text-champagne flex-none mt-0.5" />
            {addressLine(job.pickup) || "Pickup"}
            {job.pickup?.postcode ? ` · ${job.pickup.postcode}` : ""}
          </p>
          {asDirected ? (
            <p className="flex items-start gap-2 text-champagne">
              <Clock className="w-4 h-4 flex-none mt-0.5" />
              At your passenger's direction
              {job.as_directed_hours ? ` · ${job.as_directed_hours} hours` : ""}
            </p>
          ) : (
            <p className="flex items-start gap-2">
              <ArrowRight className="w-4 h-4 flex-none mt-0.5" />
              {addressLine(job.dropoff) || "Destination"}
              {job.dropoff?.postcode ? ` · ${job.dropoff.postcode}` : ""}
            </p>
          )}
        </div>

        {asDirected && canSayWhere(job.driver_status) && (
          <DestinationBox
            chosen={named(job)?.place ?? null}
            changing={naming === job.reference}
            onChange={() => setNaming(job.reference)}
            onPick={(picked) => void setDestination(job, picked)}
          />
        )}

        <NavigateRow
          job={job}
          asDirected={asDirected}
          chosen={named(job) ? placeFrom(named(job)!.place) : null}
          onDrive={(what) => startDrive(job, what)}
        />

        {wantsBoard(job.driver_status) && (
          <button
            type="button"
            onClick={() => setBoard(job.name || "")}
            className="w-full flex items-center justify-center gap-2 border border-border hover:border-champagne-muted py-2.5 text-[11px] tracking-[0.2em] uppercase text-smoke hover:text-champagne transition-colors"
          >
            <IdCard className="w-4 h-4" />
            Nameboard
          </button>
        )}

        {(job.notes || (job.children?.length ?? 0) > 0 || seatsNeeded(job)) && (
          <div className="border border-champagne-muted bg-champagne/5 px-3 py-2 text-xs text-smoke space-y-1">
            {(job.children?.length ?? 0) > 0 && (
              <p className="text-champagne">
                {job.children!.length} child{job.children!.length > 1 ? "ren" : ""} aboard, ages{" "}
                {job.children!.map((c) => c.age).join(", ")}
              </p>
            )}
            {/* Said separately from the children, and first, because this one
                is a job to do rather than something to expect. */}
            {seatsNeeded(job) && (
              <p className="text-champagne">Fit {seatsNeeded(job)} before you set off</p>
            )}
            {job.notes && <p className="whitespace-pre-wrap">{job.notes}</p>}
          </div>
        )}
      </div>
    );
  };

  const driving = driveFor
    ? allJobs.find((j) => j.reference === driveFor.reference) ?? null
    : null;

  return (
    <div className="min-h-screen bg-background">
      {board !== null && <Nameboard name={board} onClose={() => setBoard(null)} />}
      {driving && driveFor && (
        <DriveScreen
          reference={driving.reference}
          to={
            driveFor.what === "pickup"
              ? driving.pickup
              : driving.journey_type === "hourly"
                ? (named(driving) ? placeFrom(named(driving)!.place) : null)
                : driving.dropoff
          }
          what={driveFor.what}
          status={driving.driver_status}
          asDirected={driving.journey_type === "hourly"}
          onAdvance={(kind) =>
            advance(
              driving,
              kind,
              // Waiting on an hourly hire happens at the address they drove
              // to, which is better than asking the phone where it is
              kind === "waiting" && named(driving) ? named(driving)!.place : ""
            )
          }
          onSetDown={() => reachedIt(driving, "dropoff")}
          onEta={(seconds) => {
            etaSeconds.current = seconds;
          }}
          onDestination={(picked) => void setDestination(driving, picked)}
          onClose={() => setDriveFor(null)}
        />
      )}
      <Header compact={onTheJob} />
      <main
        className={
          isInstalledApp()
            ? `pb-[calc(env(safe-area-inset-bottom)+6rem)] ${
                onTheJob
                  ? "pt-[calc(env(safe-area-inset-top)+4rem)]"
                  : "pt-[calc(env(safe-area-inset-top)+8.5rem)]"
              }`
            : onTheJob
              ? "pt-24 pb-28"
              : "pt-40 md:pt-44 pb-28"
        }
      >
        <div className="container mx-auto px-6 max-w-2xl space-y-5">
          {/* Who and when, and a way back for the office, who drive to test.
              Put away while a job is running: it is the one screen a
              chauffeur reads at arm's length in a dark car. */}
          <div className={`flex items-baseline gap-3 ${onTheJob ? "hidden" : ""}`}>
            <p className="text-champagne text-xs tracking-[0.4em] uppercase">Chauffeur</p>
            <p className="text-smoke text-xs tracking-[0.15em]">
              {ukDay(current?.collection_at ?? null)}
            </p>
            {isAdmin && (
              <span className="ml-auto flex items-center gap-4">
                <Link
                  to="/bookings"
                  className="text-smoke hover:text-foreground transition-colors text-[10px] tracking-[0.2em] uppercase"
                >
                  Member
                </Link>
                <Link
                  to="/admin"
                  className="text-smoke hover:text-foreground transition-colors text-[10px] tracking-[0.2em] uppercase"
                >
                  Admin
                </Link>
              </span>
            )}
          </div>

          <JobAlerts />

          {!onShift ? (
            /* Off duty there is nothing else to do, so signing on is the screen.
               The clock is the timesheet, so a job worked without it is hours
               nobody is paid for. */
            <div className="border border-border p-8 text-center space-y-6">
              <div>
                <p className="text-foreground text-lg font-light tracking-wide mb-2">
                  You are off duty
                </p>
                <p className="text-smoke text-xs font-light leading-relaxed max-w-sm mx-auto">
                  Your jobs appear once you sign on, and the clock starts your timesheet.
                  Sign off at the end of the day.
                </p>
              </div>
              <Button
                disabled={act.isPending}
                onClick={() => act.mutate({ action: "shift_start" })}
                className="w-full h-24 rounded-none text-xl tracking-[0.2em] uppercase font-light"
              >
                {act.isPending ? (
                  <Loader2 className="w-6 h-6 animate-spin" />
                ) : (
                  <UserPlus className="w-6 h-6 mr-3" />
                )}
                Sign on
              </Button>

              <WeekAhead diary={diary} />
            </div>
          ) : (
            <>
              {/* On duty, the clock gets out of the way and the jobs take over */}
              <div className="flex items-center justify-between gap-4 border-b border-border pb-2.5">
                <p className="text-xs text-champagne tracking-[0.1em]">
                  On duty
                  <span className="text-smoke"> since {ukTime(shift!.started_at)}</span>
                </p>
                <button
                  disabled={act.isPending}
                  onClick={() => act.mutate({ action: "shift_end" })}
                  className="flex items-center gap-1.5 text-smoke hover:text-foreground transition-colors text-[10px] tracking-[0.2em] uppercase"
                >
                  <UserMinus className="w-3.5 h-3.5" />
                  Sign off
                </button>
              </div>

              {officeCannotSee && (
                <p className="text-[11px] text-champagne font-light leading-relaxed pt-2">
                  The office cannot see where you are. Location is switched off for this
                  app, so you will not show on their map. Your jobs still work normally.
                </p>
              )}

              {/* Signed on says the timesheet is running. Up says they are
                  awake, out, and able to work, which is the thing the office
                  spends its morning ringing round to find out. It is asked
                  for here, first, rather than waiting on a job to hang it
                  off, and it goes away for the rest of the shift. */}
              {!shift!.up_at && (
                <div className="border border-champagne bg-champagne/10 p-5 space-y-4">
                  <div>
                    <p className="text-foreground text-base font-light tracking-wide">
                      Are you up and running?
                    </p>
                    <p className="text-smoke text-xs mt-1 leading-relaxed">
                      One tap tells the office you are awake and out. They stop ringing round.
                    </p>
                  </div>
                  <Button
                    disabled={act.isPending}
                    onClick={sayUp}
                    className="w-full h-20 rounded-none text-xl tracking-[0.2em] uppercase font-light"
                  >
                    {act.isPending ? (
                      <Loader2 className="w-6 h-6 animate-spin" />
                    ) : (
                      <Sun className="w-6 h-6 mr-3" />
                    )}
                    I am up
                  </Button>
                </div>
              )}

          {/* Faz, 2 January: a chauffeur with nothing booked, saying what he
              is doing, so the office stops ringing round to find out. Only
              while there is no job in hand: the moment one starts it is not
              true any more, and the function clears the note itself. */}
          {onShift && !onTheJob && (
            <StandingBy
              doing={shift?.doing ?? null}
              saidAt={shift?.doing_at ? ukTime(shift.doing_at) : null}
              pending={act.isPending}
              onSay={sayDoing}
            />
          )}

          {onShift && !onTheJob && <MonthHours />}

          {/*
            Work the office has sent and nobody has answered.
            Above everything, and shown whether or not they are signed on: a
            chauffeur deciding on Monday whether Thursday is possible is not
            on duty while he does it.
          */}
          {unanswered.map((job) => (
            <div key={job.reference} className="border border-champagne bg-champagne/5 p-5 space-y-4">
              <div>
                <p className="text-[10px] tracking-[0.2em] uppercase text-champagne">
                  The office has put you on this
                </p>
                <p className="font-mono text-champagne text-lg mt-2">{ukWhen(job.collection_at)}</p>
                <p className="text-foreground text-xl font-light">{job.name || "Passenger"}</p>
                <p className="text-smoke text-xs mt-1">{addressLine(job.pickup) || job.pickup?.postcode}</p>
              </div>

              {decliningFor === job.reference ? (
                <div className="space-y-3">
                  <p className="text-smoke text-xs">
                    Say why, so the office can cover it. It goes straight back on their board.
                  </p>
                  <Input
                    value={declineReason}
                    onChange={(e) => setDeclineReason(e.target.value)}
                    placeholder="e.g. car in for its MOT that morning"
                    className="h-12 rounded-none text-base"
                    maxLength={500}
                    autoFocus
                  />
                  <div className="flex gap-3">
                    <Button
                      variant="outline"
                      className="flex-1 h-12 rounded-none"
                      onClick={() => {
                        setDecliningFor("");
                        setDeclineReason("");
                      }}
                    >
                      Back
                    </Button>
                    <Button
                      className="flex-1 h-12 rounded-none"
                      disabled={act.isPending}
                      onClick={() => respond(job, "decline")}
                    >
                      {act.isPending ? <Loader2 className="w-5 h-5 animate-spin" /> : "Tell the office"}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex gap-3">
                  <Button
                    className="flex-1 h-16 rounded-none text-base tracking-[0.1em] uppercase font-light"
                    disabled={act.isPending}
                    onClick={() => respond(job, "accept")}
                  >
                    {act.isPending ? <Loader2 className="w-5 h-5 animate-spin" /> : "Accept"}
                  </Button>
                  <Button
                    variant="outline"
                    className="flex-1 h-16 rounded-none text-base tracking-[0.1em] uppercase font-light"
                    onClick={() => setDecliningFor(job.reference)}
                  >
                    I cannot
                  </Button>
                </div>
              )}
            </div>
          ))}

          {isLoading ? (
            <div className="py-16 text-center">
              <Loader2 className="w-6 h-6 animate-spin text-champagne mx-auto" />
            </div>
          ) : (
            <>
              {current ? (
                <>
                  {/* The job in hand, then the buttons, which is most of the screen */}
                  <div className="border border-border p-5">{jobHead(current)}</div>
                  {/* The passenger's map has stopped moving and only the
                      chauffeur can do anything about it */}
                  {notReporting && reportingFor === current.reference && (
                    <div className="border border-champagne bg-champagne/10 px-4 py-3">
                      <p className="text-sm text-foreground">{notReporting}</p>
                      <p className="text-smoke text-xs mt-1">
                        Keep this screen open and check location is on for Apexia. It fixes
                        itself as soon as a position comes through.
                      </p>
                    </div>
                  )}
                  {reportingFor === current.reference && !notReporting && (
                    <p className="text-smoke/70 text-[11px] tracking-[0.1em] flex items-center gap-2">
                      <Navigation className="w-3 h-3 text-champagne" />
                      Leave this screen open so your passenger can follow the car
                    </p>
                  )}
                  <div className="space-y-4">
                    {onTheJob && stepRail(current)}
                    {bigButtons(current)}
                  </div>

                  {/* Anything worth recording that is not a step: drinks on
                      an Amex, a wait nobody booked, a change made in the car */}
                  {current.driver_status && !isFinished(current.driver_status) && (
                    <div className="flex items-center gap-2">
                      <Input
                        value={noteText}
                        onChange={(e) => setNoteText(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && addNote(current)}
                        placeholder="Add a note, e.g. drinks paid by Amex"
                        className="h-12 rounded-none text-base"
                        maxLength={500}
                      />
                      <Button
                        variant="outline"
                        disabled={act.isPending || !noteText.trim()}
                        onClick={() => addNote(current)}
                        className="h-12 px-5 rounded-none text-xs tracking-[0.15em] uppercase flex-none"
                      >
                        Add
                      </Button>
                    </div>
                  )}

                  {/* What has happened on this job so far */}
                  {(() => {
                    const mine = waypoints.filter((w) => w.booking_reference === current.reference);
                    if (mine.length === 0) return null;
                    return (
                      <ul className="space-y-1.5 pt-1">
                        {mine.map((w) => (
                          <li key={w.id} className="flex items-baseline gap-3 text-xs">
                            <span className="font-mono text-smoke/70 flex-none">
                              {ukTime(w.recorded_at)}
                            </span>
                            <span className="text-champagne flex-none">{stepLabel[w.kind]}</span>
                            {/* A note is written one-handed at a kerb, so the
                                first go is rarely the right one. Tap it to
                                put it right, until the office has the job. */}
                            {w.kind === "note" && !current.job_report_sent_at ? (
                              editingNote?.id === w.id ? (
                                <span className="flex-1 flex items-center gap-2">
                                  <Input
                                    autoFocus
                                    value={editingNote.text}
                                    onChange={(e) =>
                                      setEditingNote({ id: w.id, text: e.target.value })
                                    }
                                    onKeyDown={(e) => e.key === "Enter" && saveNote()}
                                    className="h-9 rounded-none text-sm"
                                    maxLength={500}
                                  />
                                  <button
                                    type="button"
                                    onClick={saveNote}
                                    className="text-champagne tracking-[0.15em] uppercase text-[10px] flex-none"
                                  >
                                    Save
                                  </button>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setEditingNote({ id: w.id, text: w.note })}
                                  className="text-smoke text-left underline decoration-dotted underline-offset-4"
                                >
                                  {w.note}
                                </button>
                              )
                            ) : (
                              <span className="text-smoke">
                                {[w.place, w.note].filter(Boolean).join(" · ")}
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>
                    );
                  })()}
                </>
              ) : queue.length > 0 ? (
                /* Nothing on today, but something later in the week. Said
                   plainly, because the alternative was handing him the next
                   job whatever day it was on and hoping he noticed. The jobs
                   themselves are listed below, with their days on them. */
                <div className="border border-border p-8 text-center">
                  {done.length > 0 && (
                    <CheckCheck className="w-6 h-6 text-champagne mx-auto mb-3" strokeWidth={1.5} />
                  )}
                  <p className="text-foreground text-sm mb-2">
                    {done.length > 0 ? "Nothing else today" : "No jobs today"}
                  </p>
                  <p className="text-smoke text-xs font-light leading-relaxed max-w-sm mx-auto">
                    Your next is {ukDay(queue[0].collection_at)} at {ukTime(queue[0].collection_at)}.
                    It is below, and it is not yours to start until the day itself.
                  </p>
                </div>
              ) : done.length > 0 ? (
                <div className="border border-border p-8 text-center">
                  <CheckCheck className="w-6 h-6 text-champagne mx-auto mb-3" strokeWidth={1.5} />
                  <p className="text-foreground text-sm mb-2">Every job finished</p>
                  <p className="text-smoke text-xs font-light leading-relaxed max-w-sm mx-auto">
                    Nothing else is assigned to you. Sign off above when you are done for the day.
                  </p>
                </div>
              ) : (
                <div className="border border-border p-8 text-center">
                  <p className="text-foreground text-sm mb-2">No jobs assigned to you</p>
                  <p className="text-smoke text-xs font-light leading-relaxed max-w-sm mx-auto">
                    Nothing has been sent to your phone yet. Not every job reaches the app:
                    anything booked straight into Dispatch still comes to you the usual way, so
                    check with the office for today's run.
                  </p>
                </div>
              )}

              {/* Still to come. Shown, but not workable until its turn. */}
              {queue.length > 0 && (
                <div className="pt-2">
                  <div className="flex items-baseline gap-3 mb-3">
                    <p className="text-smoke text-[10px] tracking-[0.2em] uppercase">
                      {ahead.length} still to come
                    </p>
                    {/* Faz, 31 December: the same today, this week and this
                        month the office has. Today is the section above. */}
                    <div className="ml-auto flex items-center gap-1">
                      {([
                        ["week", "Week"],
                        ["month", "Month"],
                        ["all", "All"],
                      ] as [Span, string][]).map(([value, label]) => (
                        <button
                          key={value}
                          type="button"
                          onClick={() => setSpan(value)}
                          aria-pressed={span === value}
                          className={`px-2.5 py-1 text-[10px] tracking-[0.15em] uppercase border transition-colors ${
                            span === value
                              ? "border-champagne text-champagne"
                              : "border-border/60 text-smoke"
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Nothing in the span chosen, but something beyond it.
                      Said plainly rather than left looking like no work. */}
                  {ahead.length === 0 && (
                    <p className="text-smoke text-xs font-light mb-3">
                      Nothing in the next {span === "week" ? "week" : "month"}.
                      Your next is {ukDay(queue[0].collection_at)}.
                    </p>
                  )}

                  {aheadByDay.map(([day, jobs]) => (
                    <div key={day} className="mb-3">
                      <p className="text-smoke/70 text-[10px] tracking-[0.2em] uppercase mb-1.5">
                        {day === "no-date"
                          ? "Day still to be confirmed"
                          : `${ukDay(jobs[0].collection_at)} · ${jobs.length} ${
                              jobs.length === 1 ? "job" : "jobs"
                            }`}
                      </p>
                  <ul className="space-y-2">
                    {jobs.map((j) => (
                      <li key={j.reference} className="border border-border/60">
                        <button
                          type="button"
                          onClick={() => setReading((r) => (r === j.reference ? "" : j.reference))}
                          aria-expanded={reading === j.reference}
                          className="w-full px-3 py-2.5 flex items-baseline gap-3 text-xs text-left"
                        >
                          <span className="font-mono text-smoke/70 flex-none">
                            {ukWhen(j.collection_at)}
                          </span>
                          {/*
                            * The passenger wins this line.
                            *
                            * Faz, 2 January: no client name on the job ahead.
                            * It was always being sent and drawn here, but the
                            * slot on the right was set never to shrink and
                            * fell back to the whole address when a job had no
                            * postcode of its own, which is every job that came
                            * in with the postcode written into the address.
                            * A line1, town and postcode in that slot left the
                            * name nothing to be drawn in, so it vanished. The
                            * name now takes the room and the hint of where
                            * gives way, rather than the other way round.
                            */}
                          <span className="text-foreground truncate min-w-0 flex-1">{j.name}</span>
                          <span className="text-smoke flex-none truncate max-w-[38%]">
                            {whereShort(j.pickup)}
                          </span>
                          <ChevronDown
                            className={`w-3.5 h-3.5 text-smoke flex-none transition-transform ${
                              reading === j.reference ? "rotate-180" : ""
                            }`}
                          />
                        </button>

                        {/* Everything he needs to plan around it, and nothing
                            he can press. The office asked for this the day a
                            job four days out was handed over with the route
                            and every step button live on it. */}
                        {reading === j.reference && (
                          <div className="px-3 pb-3 space-y-2 text-xs border-t border-border/60 pt-3">
                            <p className="flex items-start gap-2 text-smoke">
                              <MapPin className="w-3.5 h-3.5 text-champagne flex-none mt-0.5" />
                              <span>
                                {addressLine(j.pickup) || "Pickup"}
                                {j.pickup?.postcode ? ` · ${j.pickup.postcode}` : ""}
                              </span>
                            </p>
                            {j.journey_type === "hourly" ? (
                              <p className="flex items-start gap-2 text-champagne">
                                <Clock className="w-3.5 h-3.5 flex-none mt-0.5" />
                                <span>
                                  At your passenger's direction
                                  {j.as_directed_hours ? ` · ${j.as_directed_hours} hours` : ""}
                                </span>
                              </p>
                            ) : (
                              <p className="flex items-start gap-2 text-smoke">
                                <ArrowRight className="w-3.5 h-3.5 flex-none mt-0.5" />
                                <span>
                                  {addressLine(j.dropoff) || "Destination"}
                                  {j.dropoff?.postcode ? ` · ${j.dropoff.postcode}` : ""}
                                </span>
                              </p>
                            )}
                            <p className="text-foreground">{j.name}</p>
                            <p className="text-smoke/80">
                              {j.vehicle}
                              {j.passengers ? ` · ${j.passengers} up` : ""}
                              {j.bags ? ` · ${j.bags} bag${j.bags === 1 ? "" : "s"}` : ""}
                            </p>
                            {j.notes && <p className="text-smoke/80 leading-relaxed">{j.notes}</p>}
                            <p className="text-smoke/60 pt-1">
                              {ukDay(j.collection_at)}, so there is nothing to press on it yet.
                              It becomes yours to work on the morning itself.
                            </p>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                    </div>
                  ))}
                </div>
              )}

              {/* Finished, and out of the way */}
              {done.length > 0 && (
                <div className="pt-2">
                  <button
                    onClick={() => setShowEarlier((v) => !v)}
                    className="text-smoke text-[10px] tracking-[0.2em] uppercase flex items-center gap-2"
                  >
                    <CheckCheck className="w-3.5 h-3.5 text-champagne" />
                    {done.length} finished {done.length === 1 ? "job" : "jobs"}
                  </button>
                  {showEarlier && (
                    <ul className="mt-3 space-y-2">
                      {done.map((j) => {
                        const clearedAt = waypoints
                          .filter(
                            (w) => w.booking_reference === j.reference && isFinished(w.kind)
                          )
                          .at(-1);
                        const canUndo = undoMinutesLeft(j) > 0;
                        // A job nobody turned up for is finished, but it is
                        // not finished in the same sense, and a chauffeur
                        // scanning their day should be able to see which was
                        // which without opening anything.
                        const ended =
                          j.driver_status === "no_show" || clearedAt?.kind === "no_show"
                            ? "No show"
                            : "Cleared";
                        return (
                          <li
                            key={j.reference}
                            className={`border px-3 py-2.5 flex items-baseline gap-3 text-xs ${
                              canUndo ? "border-champagne-muted" : "border-border/40 opacity-60"
                            }`}
                          >
                            <CheckCheck className="w-3.5 h-3.5 text-champagne flex-none" />
                            <span className="font-mono text-smoke/70 flex-none">
                              {ukWhen(j.collection_at)}
                            </span>
                            <span className="text-foreground truncate">{j.name}</span>
                            <span className="text-smoke ml-auto flex-none">
                              {clearedAt ? `${ended} ${ukTime(clearedAt.recorded_at)}` : ended}
                            </span>
                            {canUndo && (
                              <button
                                disabled={act.isPending}
                                onClick={() =>
                                  act.mutate({ action: "undo_clear", reference: j.reference })
                                }
                                className="flex-none text-champagne tracking-[0.15em] uppercase text-[10px] underline underline-offset-4"
                              >
                                Undo
                              </button>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              )}
            </>
          )}
            </>
          )}

          {/* Their own paperwork, which the office holds and acts on. Quiet
              while a job is running, never gone: nothing here should compete
              with the job in front of them, and a chauffeur who is not also
              an admin has no other screen to find this on. */}
          <DriverPaperwork send={callDriver} quiet={onTheJob} />

          {/*
            Which build this is.

            A chauffeur reporting a fault from the kerb can read this out, and
            twice now the answer to "what are you running" has cost a round
            trip because the number existed nowhere a person could see it.
          */}
          <p className="pt-6 text-center text-[10px] tracking-[0.2em] uppercase text-smoke/50">
            {releaseLine()}
          </p>
        </div>
      </main>

      {/* The job after this one, kept to a thin line along the bottom */}
      {next && (
        <div className="app-dock fixed bottom-0 left-0 right-0 z-40 bg-background/95 backdrop-blur-md border-t border-border pb-[env(safe-area-inset-bottom)]">
          <div className="container mx-auto px-6 max-w-2xl py-3 flex items-center gap-3 text-xs">
            <span className="text-champagne tracking-[0.2em] uppercase text-[10px] flex-none">Next</span>
            <span className="font-mono text-smoke/80 flex-none">{ukWhen(next.collection_at)}</span>
            <span className="text-foreground truncate">{next.name}</span>
            <span className="text-smoke ml-auto flex-none">
              {next.pickup?.postcode || addressLine(next.pickup)}
            </span>
          </div>
        </div>
      )}
    </div>
  );
};

export default Driver;
