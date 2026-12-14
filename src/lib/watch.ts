import { registerPlugin } from "@capacitor/core";
import { addressLine } from "@/lib/addressBook";
import { stillRunning } from "@/lib/bookingLive";
import { isInstalledApp } from "@/lib/appLinks";

interface WatchBridgePlugin {
  setNextJourney(options: { journey?: Record<string, unknown> }): Promise<{ sent: boolean }>;
}

const WatchBridge = registerPlugin<WatchBridgePlugin>("WatchBridge");

/** The shape the watch app decodes. Keep in step with Journey.swift. */
interface WatchJourney {
  reference: string;
  /** Seconds since Apple's reference date, which is what Swift's Date decodes */
  startsAt: number;
  pickup: string;
  dropoff: string;
  vehicle: string;
  registration: string;
  chauffeur: string;
  chauffeurPhone: string;
}

/** 1 Jan 2001 UTC, the zero point Swift's Date encodes against */
const APPLE_EPOCH = Date.UTC(2001, 0, 1);

/**
 * Every part of an address is optional here, which is looser than the address
 * book's own type. A booking stores whatever the member gave it, and
 * addressLine already drops the blanks, so insisting on the full set would
 * only mean casting at the call site.
 */
interface LooseAddress {
  line1?: string;
  line2?: string;
  town?: string;
  postcode?: string;
}

type Row = Parameters<typeof stillRunning>[0] & {
  reference: string | null;
  vehicle?: string | null;
  collection_at?: string | null;
  pickup?: LooseAddress | null;
  dropoff?: LooseAddress | null;
};

const line = (a: LooseAddress | null | undefined) =>
  a ? addressLine(a as Parameters<typeof addressLine>[0]) : "";

/**
 * Tell the watch which car is next.
 *
 * Called from the bookings screen, because that is where the answer already
 * is: the phone has just fetched and sorted the list to draw it, so working
 * it out again on a timer, or asking the watch to fetch for itself, would be
 * the same answer bought twice.
 *
 * Sending nothing is deliberate when there is nothing booked. A member who
 * has just cancelled should find an empty watch rather than the journey they
 * cancelled.
 */
export const sendNextJourneyToWatch = async (rows: Row[] | undefined) => {
  // Nothing to talk to on the website or on Android.
  if (!isInstalledApp()) return;

  const now = Date.now();
  const next = (rows ?? [])
    .filter((b) => b.reference && b.collection_at && stillRunning(b, now))
    // The list arrives newest first, so the soonest journey is the last one
    .sort((a, b) =>
      new Date(a.collection_at!).getTime() - new Date(b.collection_at!).getTime()
    )[0];

  try {
    if (!next) {
      await WatchBridge.setNextJourney({});
      return;
    }
    const journey: WatchJourney = {
      reference: next.reference!,
      startsAt: (new Date(next.collection_at!).getTime() - APPLE_EPOCH) / 1000,
      pickup: line(next.pickup),
      dropoff: line(next.dropoff),
      vehicle: next.vehicle ?? "",
      // The member's own booking row carries neither of these: who is driving
      // and what they are driving live on the operations side. The watch says
      // so plainly rather than showing a gap, and these fill in when the
      // member's view of a journey does.
      registration: "",
      chauffeur: "",
      chauffeurPhone: "",
    };
    await WatchBridge.setNextJourney({ journey: journey as unknown as Record<string, unknown> });
  } catch {
    // A watch that is a few minutes out of date is not worth an error on the
    // phone, and most members have no watch at all.
  }
};
