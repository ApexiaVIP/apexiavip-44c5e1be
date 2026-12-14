import { useCallback, useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { Loader2, Phone, RefreshCw } from "lucide-react";
import MemberLayout from "@/components/MemberLayout";
import { useAuth } from "@/hooks/useAuth";
import { invokeDesk, deskLabel, deskDateKey, type DeskJourney } from "@/lib/desk";

/**
 * The club's day sheet, on a phone.
 *
 * The travel desk itself is a desktop product and is left out of the store
 * apps on purpose. But the people who run it are not at a desk on a match
 * day, and the one thing they need in their hand is what is happening today:
 * who is travelling, in what, and whether the car has a chauffeur on it yet.
 * So this is the reading half of the desk and none of the writing half.
 *
 * It shows the whole desk's journeys rather than only the ones this person
 * keyed, because a desk is a team and the question on a match day is "where
 * is that car", not "where is my car". What counts as the whole desk is the
 * server's business: it answers for the caller's own desk and, where an
 * account is limited to certain groups, only those groups. Nothing on this
 * screen widens that, and nothing here can reach another club's desk.
 */

const SKY = "#6CABDD";

/** How far ahead the sheet runs. A fortnight covers the fixture list. */
const DAYS_AHEAD = 13;

const timeOf = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleTimeString("en-GB", {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Europe/London",
      })
    : "Time to confirm";

const dayHeading = (key: string) => {
  const d = new Date(`${key}T12:00:00Z`);
  const today = deskDateKey(new Date());
  const label = d.toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "Europe/London",
  });
  return key === today ? `Today, ${label}` : label;
};

/** Cancelled journeys stay in the record but are not the day's work. */
const isOff = (status: string) => /cancel/i.test(status);

const DeskJourneys = () => {
  const { user, profile, loading, mfaVerified, mfaResolved } = useAuth();
  const desk = profile?.corporate ?? "";

  const [journeys, setJourneys] = useState<DeskJourney[]>([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setBusy(true);
    setError(null);
    const from = new Date();
    const to = new Date(Date.now() + DAYS_AHEAD * 86400000);
    try {
      const data = await invokeDesk({
        action: "schedule",
        date: deskDateKey(from),
        dateTo: deskDateKey(to),
        desk,
      });
      setJourneys((data.schedule ?? []) as DeskJourney[]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load the day sheet.");
    } finally {
      setBusy(false);
    }
  }, [desk]);

  useEffect(() => {
    if (desk) load();
  }, [desk, load]);

  if (loading || !mfaResolved) {
    return (
      <MemberLayout>
        <div className="flex justify-center py-24">
          <Loader2 className="w-6 h-6 text-champagne animate-spin" />
        </div>
      </MemberLayout>
    );
  }
  if (!user || !mfaVerified) return <Navigate to="/login" replace />;
  // Nobody without a desk has anything to see here, and the server would
  // refuse them anyway. Sending them to their own bookings is the kinder end.
  if (!desk) return <Navigate to="/bookings" replace />;

  const days = [...new Set(journeys.map((j) => (j.collection_at ? deskDateKey(new Date(j.collection_at)) : "")))]
    .filter(Boolean)
    .sort();

  return (
    <MemberLayout>
      <div className="container mx-auto px-6 max-w-2xl">
        <div className="flex items-start justify-between gap-4 mb-10">
          <div>
            <p className="text-xs tracking-[0.35em] uppercase mb-2" style={{ color: SKY }}>
              {deskLabel(desk)}
            </p>
            <h1 className="font-display text-3xl text-foreground tracking-tight">Journeys</h1>
          </div>
          <button
            type="button"
            onClick={load}
            disabled={busy}
            className="text-smoke hover:text-foreground transition-colors p-2 -mr-2 disabled:opacity-40"
            aria-label="Refresh the day sheet"
          >
            <RefreshCw className={`w-4 h-4 ${busy ? "animate-spin" : ""}`} strokeWidth={1.5} />
          </button>
        </div>

        {error && (
          <p className="border border-destructive/40 text-destructive text-sm px-4 py-3 mb-8">{error}</p>
        )}

        {busy && journeys.length === 0 && (
          <div className="flex justify-center py-16">
            <Loader2 className="w-6 h-6 text-champagne animate-spin" />
          </div>
        )}

        {!busy && !error && days.length === 0 && (
          <p className="text-smoke text-sm tracking-wider py-12">
            Nothing booked for the next fortnight.
          </p>
        )}

        {days.map((day) => (
          <section key={day} className="mb-12">
            <h2 className="text-foreground text-xs tracking-[0.25em] uppercase pb-3 mb-6 border-b border-border">
              {dayHeading(day)}
            </h2>
            <ul className="space-y-6">
              {journeys
                .filter((j) => j.collection_at && deskDateKey(new Date(j.collection_at)) === day)
                .map((j) => (
                  <li
                    key={j.reference ?? `${j.name}-${j.collection_at}`}
                    className={`border-l-2 pl-4 ${isOff(j.status) ? "opacity-50" : ""}`}
                    style={{ borderColor: isOff(j.status) ? undefined : SKY }}
                  >
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="text-foreground text-sm tracking-[0.1em]">
                        {timeOf(j.collection_at)}
                      </p>
                      <p className="text-smoke text-[10px] tracking-[0.2em] uppercase">
                        {j.live?.bookingStatus || j.status}
                      </p>
                    </div>

                    <p className="text-foreground text-base mt-1">{j.name}</p>

                    <p className="text-smoke text-sm mt-2 leading-relaxed">
                      {j.pickup?.line1 ?? "Pickup to confirm"}
                      {j.via?.length ? ` via ${j.via.map((v) => v.line1).filter(Boolean).join(", ")}` : ""}
                      {j.dropoff?.line1 ? ` to ${j.dropoff.line1}` : ""}
                    </p>

                    <p className="text-smoke/70 text-xs mt-2 tracking-wider">
                      {j.client_car?.make_model
                        ? `${j.client_car.make_model}${j.client_car.registration ? `, ${j.client_car.registration}` : ""}`
                        : j.vehicle}
                      {j.live?.vehicleRegistration ? ` · ${j.live.vehicleRegistration}` : ""}
                    </p>

                    {/* A chauffeur the club can actually reach is the whole
                        point of carrying this screen on a match day */}
                    {j.live?.driverName && (
                      <p className="text-xs mt-3 tracking-wider" style={{ color: SKY }}>
                        {j.live.driverMobile ? (
                          <a href={`tel:${j.live.driverMobile}`} className="inline-flex items-center gap-2">
                            <Phone className="w-3 h-3" strokeWidth={1.5} />
                            {j.live.driverName}
                          </a>
                        ) : (
                          j.live.driverName
                        )}
                      </p>
                    )}
                  </li>
                ))}
            </ul>
          </section>
        ))}

        <p className="text-smoke/60 text-xs tracking-wider border-t border-border pt-6 mt-4">
          Booking, amending and cancelling stay on the travel desk at your computer.
        </p>
      </div>
    </MemberLayout>
  );
};

export default DeskJourneys;
