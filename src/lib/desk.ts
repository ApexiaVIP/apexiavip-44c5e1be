import { supabase } from "@/integrations/supabase/client";

/**
 * Talking to a club travel desk.
 *
 * This lives outside the portal because the portal is desktop only and is
 * swapped for a stub in the store apps. The app still has to reach the same
 * desk, so the call belongs here where both can get at it.
 *
 * Every desk action is authorised on the server against the caller's own
 * profile: which desk they are on, and which groups of that desk they may
 * see. Nothing here decides who sees what, and nothing here should.
 */

/** Invoke the desk's edge function, surfacing the server's error message. */
export const invokeDesk = async (body: Record<string, unknown>) => {
  const { data, error } = await supabase.functions.invoke("corporate-booking", { body });
  if (error) {
    let message = "Something went wrong. Please try again.";
    try {
      const parsed = await (error as { context?: Response }).context?.json();
      if (parsed?.error) message = parsed.error;
    } catch {
      // keep generic message
    }
    throw new Error(message);
  }
  if (!data?.success) throw new Error(data?.error ?? "Something went wrong. Please try again.");
  return data;
};

/**
 * The group a new person joins.
 *
 * The picker shows the first group it offers when nobody has touched it, so
 * that is the group the desk believes it is adding to. Submitting the raw
 * state instead sent an empty group, which the server refuses with "Choose a
 * group", and a desk that is not limited to one group could not add anybody
 * at all. What is shown and what is sent have to come from here, both.
 */
export const groupToAdd = (chosen: string, offered: string[]) =>
  chosen || offered[0] || "";

/**
 * What the club calls this desk. The men's desk is the older one and carries
 * the plain name, which is what its users have always seen.
 */
export const deskLabel = (desk: string) =>
  desk === "mcfcw" ? "Women's Team Travel Desk" : "Team Travel Desk";

/** One journey on a desk's day sheet, as the schedule action returns it. */
export interface DeskJourney {
  reference: string | null;
  name: string;
  vehicle: string;
  passengers: number | null;
  collection_at: string | null;
  pickup: { line1?: string } | null;
  dropoff: { line1?: string } | null;
  via: { line1?: string }[] | null;
  status: string;
  notes?: string | null;
  client_car?: { make_model?: string; registration?: string } | null;
  /** Filled in by Dispatch once a chauffeur and car are allocated */
  live: {
    bookingStatus: string | null;
    driverName: string;
    driverMobile: string;
    vehicleDescription: string;
    vehicleRegistration: string;
  } | null;
}

/** `2026-12-14` for a date, in the only timezone the desk works in. */
export const deskDateKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
