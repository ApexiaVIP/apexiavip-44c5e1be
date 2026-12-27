import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { ukWallClockUtc } from "../_shared/ukTime.ts";
// A desk invites its own people, and makes the same kind of member the
// office makes
import { createMember, isValidPhone, trySendSms } from "../_shared/members.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const MAX_REQUESTS_PER_HOUR = 20;
// Dispatch refuses a whole status request when any booking in it was asked
// about in the last thirty seconds, so the day view holds back anything asked
// about more recently than this, as booking-status, booking-watch and driver do.
const HOLD_IF_ASKED_WITHIN_MS = 32_000;
const MAX_CARS = 10;

import {
  parseChildren,
  parseClientCar,
  describeChildren,
  describeClientCar,
  type Child,
  type ClientCar,
} from "../_shared/bookingDetails.ts";
import { transferAuth, bookingTransferUrl, statusTransferUrl } from "../_shared/dispatch.ts";

const CLIENT_CAR = "Client's own car";

// Seats available per vehicle (must match the portal UI)
const CAPACITY: Record<string, number> = {
  "S-Class": 3,
  "Range Rover": 3,
  "Viano": 6,
  "JetClass": 5,
  "JetClass Senzati": 5,
  [CLIENT_CAR]: 7,
};

const vehicleToBookingClass: Record<string, string> = {
  "Range Rover": "Executive",
  "S-Class": "Executive",
  "Viano": "VIP",
  "JetClass": "VIP",
  "JetClass Senzati": "VIP",
};

const dispatchMonthNames = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

/**
 * The instant London-local midnight falls on for a given date. Stored times are
 * UTC, and in summer that is 23:00 the day before, so a schedule filtered on
 * plain UTC days puts late-night cars on the wrong sheet.
 */
const londonMidnightUtc = (dateStr: string) => {
  const naive = Date.parse(`${dateStr}T00:00:00Z`);
  for (const offsetMinutes of [0, -60]) {
    const guess = new Date(naive + offsetMinutes * 60000);
    const day = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/London",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(guess);
    const time = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/London",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(guess);
    if (day === dateStr && time === "00:00") return guess.toISOString();
  }
  return new Date(naive).toISOString();
};

const UK_POSTCODE = /\b([A-Z]{1,2}\d[A-Z\d]?)\s*(\d[A-Z]{2})\b/i;

/** Split "Etihad Stadium, Manchester M11 3FF" into its parts for Dispatch. */
const splitAddress = (raw: string) => {
  const address = raw.trim();
  const m = address.match(UK_POSTCODE);
  const postcode = m ? `${m[1].toUpperCase()} ${m[2].toUpperCase()}` : "";
  const withoutPostcode = m ? address.replace(m[0], "").trim().replace(/[,\s]+$/, "") : address;
  const parts = withoutPostcode.split(",").map((s) => s.trim()).filter(Boolean);
  // Last part before the postcode is usually the town
  const town = parts.length > 1 ? parts[parts.length - 1].replace(/[.,;]+$/, "") : "";
  const line1 = parts.length > 1 ? parts.slice(0, -1).join(", ") : withoutPostcode;
  return { line1: line1 || address, town, postcode };
};

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const sanitize = (str: string) =>
  str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Dispatch carries the first and last address plus up to 10 stops en route. */
const MAX_STOPS = 12;
/** The member booking form's own ceiling, kept the same so the two agree. */
const MAX_BAGS = 30;

interface Stop {
  type: "pickup" | "dropoff";
  address: string;
  /** Optional time for this stop; the first collection uses the car's time */
  time?: string;
  /** Who boards, or who alights; empty on a drop off means everyone aboard */
  passengers: string[];
  /** How many people an entry stands for, where it represents a party */
  counts?: Record<string, number>;
  /** Match-day front-entrance drop-off */
  greyTarmac: boolean;
}

interface CarRequest {
  stops?: Stop[];
  vehicle: string;
  time: string;
  notes: string;
  /** Car stays at the passenger's disposal; the journey has no fixed end */
  asDirected?: boolean;
  asDirectedHours?: number;
  /** Hold luggage, so the chauffeur knows the boot before they set off */
  bags?: number;
  children?: unknown;
  clientCar?: unknown;
  // Legacy single-leg shape, still accepted
  passengers?: string[];
  pickup?: string;
  destination?: string;
  greyTarmac?: boolean;
}

/** A car is an ordered run of stops; this walks it, checking it makes sense. */
const walkStops = (
  stops: Stop[],
  capacity: number,
  openEnded = false
): { error: string } | { manifest: string[]; peak: number; sizes: Map<string, number> } => {
  // Who is aboard right now, and how many seats each entry takes
  const aboard: { name: string; size: number }[] = [];
  const manifest: string[] = [];
  const sizes = new Map<string, number>();
  const seatsAboard = () => aboard.reduce((n, a) => n + a.size, 0);
  let peak = 0;

  for (const [idx, stop] of stops.entries()) {
    const at = `Stop ${idx + 1}`;
    if (stop.type === "pickup") {
      if (stop.passengers.length === 0) {
        return { error: `${at}: choose who is being picked up` };
      }
      for (const p of stop.passengers) {
        // Collecting the same people again later is normal; only someone
        // already sitting in the car cannot be collected
        if (aboard.some((a) => a.name === p)) {
          return { error: `${at}: ${p} is already in this car` };
        }
        const size = Math.floor(Number(stop.counts?.[p] ?? 1));
        if (!Number.isFinite(size) || size < 1 || size > capacity) {
          return { error: `${at}: ${p} needs a number between 1 and ${capacity}` };
        }
        sizes.set(p, size);
        aboard.push({ name: p, size });
        if (!manifest.includes(p)) manifest.push(p);
      }
      peak = Math.max(peak, seatsAboard());
      if (peak > capacity) {
        return { error: `${at}: more passengers than the vehicle seats (${capacity})` };
      }
    } else {
      const leaving = stop.passengers.length > 0 ? stop.passengers : aboard.map((a) => a.name);
      if (leaving.length === 0) {
        return { error: `${at}: nobody is in the car to drop off` };
      }
      for (const p of leaving) {
        const k = aboard.findIndex((a) => a.name === p);
        if (k === -1) return { error: `${at}: ${p} is not in this car` };
        aboard.splice(k, 1);
      }
    }
  }

  // An as-directed car keeps its passengers: the chauffeur stays with them
  if (aboard.length > 0 && !openEnded) {
    const names = aboard.map((a) => a.name);
    return {
      error: `${names.join(", ")} ${names.length === 1 ? "is" : "are"} not dropped off anywhere`,
    };
  }
  return { manifest, peak, sizes };
};

const stopsFallback = (j: { stops: Stop[] }) => j.stops[0]?.address ?? "";

/** "KAM Guests x3" where an entry stands for a party. */
const withCount = (name: string, sizes: Map<string, number>) => {
  const n = sizes.get(name) ?? 1;
  return n > 1 ? `${name} x${n}` : name;
};

/** Human route line for the chauffeur and the ops team. */
const describeRoute = (stops: Stop[], sizes: Map<string, number>) =>
  stops
    .map((s, idx) => {
      const who = s.passengers.length > 0
        ? s.passengers.map((n) => withCount(n, sizes)).join(", ")
        : s.type === "dropoff"
          ? "all remaining"
          : "";
      return `${idx + 1}) ${s.time ? `${s.time} ` : ""}${
        s.type === "pickup" ? "PICK UP" : "DROP OFF"
      }${who ? ` ${who}` : ""} at ${s.address}${s.greyTarmac ? " [GREY TARMAC]" : ""}`;
    })
    .join("; ");

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
    if (!RESEND_API_KEY) throw new Error("RESEND_API_KEY is not configured");
    const DISPATCH_TRANSFER_REFERENCE = Deno.env.get("DISPATCH_TRANSFER_REFERENCE");
    // Preferred over the reference for the password; see _shared/dispatch.ts
    const DISPATCH_TRANSFER_API_KEY = Deno.env.get("DISPATCH_TRANSFER_API_KEY") ?? "";
    if (!DISPATCH_TRANSFER_REFERENCE) throw new Error("DISPATCH_TRANSFER_REFERENCE is not configured");

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, supabaseKey);

    // Corporate desk users only: authenticated, 2FA-verified, active profile
    // carrying a corporate tag
    const authHeader = req.headers.get("Authorization") ?? "";
    const token = authHeader.replace("Bearer ", "");
    const { data: userData, error: userError } = await supabase.auth.getUser(token);
    if (userError || !userData?.user) {
      return json(401, { success: false, error: "Sign in required" });
    }
    let sessionId: string | null = null;
    try {
      const payload = JSON.parse(
        atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))
      );
      sessionId = payload?.session_id ?? null;
    } catch {
      sessionId = null;
    }
    const { data: verifiedSession } = sessionId
      ? await supabase.from("mfa_sessions").select("id").eq("session_id", sessionId).maybeSingle()
      : { data: null };
    if (!verifiedSession) {
      return json(403, { success: false, error: "Two-factor verification required" });
    }

    // Read before the desk is settled, because the caller may be asking to
    // work a desk other than their own
    const body = await req.json();

    const { data: profile } = await supabase
      .from("profiles")
      .select("status, corporate, corporate_groups, full_name, email, phone")
      .eq("id", userData.user.id)
      .maybeSingle();
    if (!profile || profile.status !== "active") {
      return json(403, { success: false, error: "Membership not active" });
    }
    if (!profile.corporate) {
      return json(403, { success: false, error: "No corporate desk access" });
    }
    let corporate = profile.corporate as string;
    // Some assistants are limited to certain groups (for example executives
    // only). Null means the whole desk.
    let groupScope: string[] | null = Array.isArray(profile.corporate_groups)
      ? (profile.corporate_groups as string[])
      : null;

    /**
     * Whether the caller is one of ours rather than the club's.
     *
     * Asked of the database rather than taken from the request, and asked
     * only once however many times an action wants to know.
     */
    let adminAnswer: boolean | null = null;
    const callerIsAdmin = async () => {
      if (adminAnswer === null) {
        const { data } = await supabase.rpc("has_role", {
          _user_id: userData.user.id,
          _role: "admin",
        });
        adminAnswer = data === true;
      }
      return adminAnswer;
    };

    // The portal's desk switch. Operations run more than one desk for the same
    // club, and an admin should not need a second login to work the other one.
    // The role is checked here rather than taken from the request, and the
    // desk has to be one we actually keep people on, so a typo cannot file a
    // booking against a desk that does not exist.
    const requestedDesk = typeof body.desk === "string" ? body.desk.trim() : "";
    if (requestedDesk && requestedDesk !== corporate) {
      if (!(await callerIsAdmin())) {
        return json(403, { success: false, error: "That desk is not yours to work" });
      }
      const { data: knownDesk } = await supabase
        .from("corporate_passengers")
        .select("corporate")
        .eq("corporate", requestedDesk)
        .limit(1)
        .maybeSingle();
      if (!knownDesk) {
        return json(400, { success: false, error: "That desk has nobody on it yet" });
      }
      corporate = requestedDesk;
      // An admin working another desk sees all of it. Their own profile's
      // group limit belongs to their own desk and means nothing here.
      groupScope = null;
    }

    /** Passengers this caller is allowed to see and book for. */
    const scopedPassengers = async (columns: string, includeRetired = false) => {
      let q = supabase
        .from("corporate_passengers")
        .select(columns)
        .eq("corporate", corporate);
      if (!includeRetired) q = q.eq("active", true);
      if (groupScope && groupScope.length > 0) q = q.in("grp", groupScope);
      const { data } = await q;
      return (data ?? []) as unknown as Record<string, unknown>[];
    };

    // A desk booking is visible to a limited assistant only if every
    // passenger on it is one of their own people; unrestricted staff see all
    const visibleNames = groupScope && groupScope.length > 0
      ? new Set((await scopedPassengers("name", true)).map((r) => r.name as string))
      : null;
    const rowVisible = (row: { name?: string | null }) => {
      if (!visibleNames) return true;
      const names = String(row.name ?? "")
        .split(",")
        .map((n) => n.trim().replace(/\s+x\d+$/i, ""))
        .filter(Boolean);
      return names.length > 0 && names.every((n) => visibleNames.has(n));
    };

    const action = typeof body.action === "string" ? body.action : "submit";

    // --- Address book management (personal and global addresses) ---
    if (action === "address_add") {
      const label = typeof body.label === "string" ? body.label.trim() : "";
      const address = typeof body.address === "string" ? body.address.trim() : "";
      const greyTarmac = body.greyTarmac === true;
      const passengerId =
        typeof body.passengerId === "string" && body.passengerId ? body.passengerId : null;
      if (!label || label.length > 80) {
        return json(400, { success: false, error: "Please give the address a short name" });
      }
      if (!address || address.length > 240) {
        return json(400, { success: false, error: "Please enter the address" });
      }
      if (passengerId) {
        const visible = await scopedPassengers("id");
        if (!visible.some((r) => r.id === passengerId)) {
          return json(400, { success: false, error: "Unknown passenger" });
        }
      }
      const { data: row, error: addError } = await supabase
        .from("corporate_addresses")
        .insert({
          corporate,
          label,
          address,
          passenger_id: passengerId,
          grey_tarmac: greyTarmac,
        })
        .select()
        .single();
      if (addError) throw addError;
      return json(200, { success: true, address: row });
    }

    /*
     * A name added to a club's list, told to us the same day.
     *
     * The desk keeps the add, because waiting on Apexia for every arrival
     * would make the list wrong rather than safe. What the club is owed is
     * that somebody outside the desk sees the list grow: a car booked for a
     * new name is billed to the club, and the argument we want to avoid is
     * the one that starts weeks later with an invoice nobody recognises.
     *
     * Nothing is sent when one of ours does it, since we already know, and a
     * failure here never costs the desk the add it just made.
     */
    const tellTheOffice = async (who: string, group: string, restored: boolean) => {
      try {
        if (await callerIsAdmin()) return;
        const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
        if (!RESEND_API_KEY) return;
        const by = String(profile.full_name ?? profile.email ?? "a desk login");
        await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${RESEND_API_KEY}`,
          },
          body: JSON.stringify({
            from: "Apexia VIP <info@apexiavip.com>",
            to: ["info@apexiavip.com"],
            // Escaped in the body, not the subject: a subject line is not
            // HTML, so escaping there only puts &amp; in front of the office.
            subject: `${corporate}: ${who} added to the passenger list`,
            html: `
              <div style="font-family: 'Helvetica Neue', sans-serif; max-width: 600px; margin: 0 auto; background: #0a0a0a; color: #e0d5c4; padding: 40px;">
                <h1 style="font-size: 20px; font-weight: 300; letter-spacing: 0.1em; border-bottom: 1px solid #2a2a2a; padding-bottom: 18px; color: #b89b5e;">
                  ${restored ? "Passenger restored" : "Passenger added"}
                </h1>
                <p style="font-size: 15px; line-height: 1.7;">
                  <strong>${sanitize(who)}</strong> was ${restored ? "put back on" : "added to"}
                  the ${sanitize(corporate)} list, in ${sanitize(group)}, by ${sanitize(by)}.
                </p>
                <p style="font-size: 13px; color: #8a8070; line-height: 1.7;">
                  Journeys booked for this name are billed to the club unless the
                  desk marks them as the passenger's own. If this name is not one
                  the club expects, take it off the list in the portal.
                </p>
              </div>`,
          }),
        });
      } catch (e) {
        console.error("Passenger added email failed:", e);
      }
    };

    if (action === "passenger_add") {
      const name = typeof body.name === "string" ? body.name.trim() : "";
      const grp = typeof body.grp === "string" ? body.grp.trim() : "";
      if (!name || name.length > 80) {
        return json(400, { success: false, error: "Enter a name" });
      }
      if (!grp) return json(400, { success: false, error: "Choose a group" });
      // A limited assistant can only add into their own groups
      if (groupScope && groupScope.length > 0 && !groupScope.includes(grp)) {
        return json(403, { success: false, error: "You cannot add someone to that group" });
      }
      const { data: existing } = await supabase
        .from("corporate_passengers")
        .select("id, active")
        .eq("corporate", corporate)
        .eq("name", name)
        .maybeSingle();
      if (existing) {
        if (existing.active) {
          return json(400, { success: false, error: `${name} is already on the list` });
        }
        // Someone previously removed comes back rather than duplicating.
        // Bringing a retired name back is the same act as adding one, so it
        // is signed the same way: the list grew, and we know who grew it.
        const { error: reviveError } = await supabase
          .from("corporate_passengers")
          .update({
            active: true,
            grp,
            is_group: body.isGroup === true,
            added_by: userData.user.id,
            added_at: new Date().toISOString(),
          })
          .eq("id", existing.id);
        if (reviveError) throw reviveError;
        await tellTheOffice(name, grp, true);
        return json(200, { success: true, id: existing.id, restored: true });
      }
      const { data: last } = await supabase
        .from("corporate_passengers")
        .select("sort")
        .eq("corporate", corporate)
        .eq("grp", grp)
        .order("sort", { ascending: false })
        .limit(1)
        .maybeSingle();
      const { data: created, error: addError } = await supabase
        .from("corporate_passengers")
        .insert({
          corporate,
          name,
          grp,
          sort: ((last?.sort as number) ?? 0) + 1,
          active: true,
          is_group: body.isGroup === true,
          added_by: userData.user.id,
          added_at: new Date().toISOString(),
        })
        .select("id")
        .single();
      if (addError) throw addError;
      await tellTheOffice(name, grp, false);
      return json(200, { success: true, id: created?.id });
    }

    /*
     * Taking somebody off a desk's list stays with Apexia.
     *
     * A desk adds its own people freely, and asks us to retire one. Decided
     * 21 December: a name coming off changes who the club can move, and that
     * is not a thing to lose to a mis-click on a shared desk login. The
     * portal only shows the button to us, and this is what makes that true
     * rather than merely tidy.
     */
    if (action === "passenger_remove") {
      if (!(await callerIsAdmin())) {
        return json(403, {
          success: false,
          error: "Ask Apexia to take somebody off the list",
        });
      }
      const id = typeof body.id === "string" && body.id ? body.id : "";
      const visible = await scopedPassengers("id");
      if (!id || !visible.some((r) => r.id === id)) {
        return json(400, { success: false, error: "Unknown passenger" });
      }
      // Retire rather than delete, so past journeys keep their names
      const { error: remError } = await supabase
        .from("corporate_passengers")
        .update({ active: false })
        .eq("id", id)
        .eq("corporate", corporate);
      if (remError) throw remError;
      return json(200, { success: true });
    }

    /*
     * Invite somebody on this desk's list to the app.
     *
     * The app only. They get an ordinary membership with no desk on it, so
     * they see their own journeys and book their own cars and are invoiced for
     * them themselves. A player is not given the desk: the desk is the whole
     * squad's movements, the address book and every colleague's journey, and
     * no club wants a player holding that.
     *
     * Scoped to the caller's own desk and their own groups, so a limited
     * assistant cannot invite somebody they are not allowed to see.
     */
    if (action === "invite_passenger") {
      const id = typeof body.id === "string" && body.id ? body.id : "";
      const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
      const phone = typeof body.phone === "string" ? body.phone.replace(/[\s\-()]/g, "") : "";

      const visible = await scopedPassengers("id, name, is_group, member_user_id");
      const who = visible.find((r) => r.id === id);
      if (!who) return json(400, { success: false, error: "Unknown passenger" });
      if (who.is_group === true) {
        return json(400, {
          success: false,
          error: "That is a group rather than a person, so there is nobody to invite",
        });
      }
      if (who.member_user_id) {
        return json(400, {
          success: false,
          error: `${who.name} already has an account. They sign in at apexiavip.com/login.`,
        });
      }
      if (!email && !phone) {
        return json(400, {
          success: false,
          error: "A mobile number or an email address is required",
        });
      }
      if (email && (!email.includes("@") || email.length > 255)) {
        return json(400, { success: false, error: "Check that email address" });
      }
      if (phone && !isValidPhone(phone)) {
        return json(400, {
          success: false,
          error: "Mobile must be in international format, for example +447700900123",
        });
      }
      if (phone && !phone.startsWith("+44") && !email) {
        return json(400, {
          success: false,
          error:
            "Somebody outside the UK needs an email address: we cannot reliably text every country, and their sign-in code would have nowhere to go.",
        });
      }

      const made = await createMember(supabase, {
        fullName: String(who.name ?? ""),
        email,
        phone,
        isDriver: false,
        invitedBy: userData.user.id,
      });
      if (made.error) return json(400, { success: false, error: made.error });

      // Written after the account exists, so a failed invitation leaves the
      // row sayable-to again rather than marked as done
      const { error: linkError } = await supabase
        .from("corporate_passengers")
        .update({ member_user_id: made.userId })
        .eq("id", id)
        .eq("corporate", corporate);
      if (linkError) throw linkError;
      return json(200, { success: true, user_id: made.userId });
    }

    /*
     * Invite somebody to work this desk: another member of the club's
     * operations staff, or a PA.
     *
     * They get the desk itself, unrestricted, which is everything the inviter
     * can do including inviting again. That is why only a caller with no group
     * limit may do it: an assistant confined to one group must not be able to
     * mint an account that is confined to nothing.
     *
     * No passenger row is needed. A PA is not somebody the desk books a car
     * for, so requiring one would mean putting a person on the travel list who
     * never travels.
     */
    if (action === "invite_desk") {
      if (groupScope && groupScope.length > 0) {
        return json(403, {
          success: false,
          error: "Only an unrestricted desk user can give somebody else the desk",
        });
      }
      const fullName = typeof body.full_name === "string" ? body.full_name.trim() : "";
      const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
      const phone = typeof body.phone === "string" ? body.phone.replace(/[\s\-()]/g, "") : "";
      if (!fullName || fullName.length > 100) {
        return json(400, { success: false, error: "Enter their name" });
      }
      if (!email || !email.includes("@") || email.length > 255) {
        // The desk is a computer product, so an address is the way in
        return json(400, { success: false, error: "Enter their work email address" });
      }
      if (phone && !isValidPhone(phone)) {
        return json(400, {
          success: false,
          error: "Mobile must be in international format, for example +447700900123",
        });
      }

      const made = await createMember(supabase, {
        fullName,
        email,
        phone,
        isDriver: false,
        invitedBy: userData.user.id,
      });
      if (made.error) return json(400, { success: false, error: made.error });

      const { error: deskError } = await supabase
        .from("profiles")
        .update({ corporate, corporate_groups: null })
        .eq("id", made.userId as string);
      if (deskError) throw deskError;

      // The membership welcome tells them they are a member, which is true and
      // is not why they were invited. This says where the desk is.
      if (phone) {
        await trySendSms(
          phone,
          "APEXIA VIP: You have been given access to your club's travel desk. Open apexiavip.com/mcfc on a computer and sign in with this mobile number - we will text you a code."
        );
      }
      return json(200, { success: true, user_id: made.userId });
    }

    if (action === "passenger_update") {
      const id = typeof body.id === "string" && body.id ? body.id : "";
      const visible = await scopedPassengers("id");
      if (!id || !visible.some((r) => r.id === id)) {
        return json(400, { success: false, error: "Unknown passenger" });
      }
      const phone = typeof body.phone === "string" ? body.phone.replace(/[\s\-()]/g, "") : "";
      const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
      if (phone && !/^\+[1-9]\d{7,14}$/.test(phone)) {
        return json(400, {
          success: false,
          error: "Enter the mobile in international format, for example +447700900123",
        });
      }
      if (email && (!email.includes("@") || email.length > 255)) {
        return json(400, { success: false, error: "Enter a valid email address" });
      }
      const notifyTarget = body.notifyTarget === "booker" ? "booker" : "passenger";
      const notifySms = body.notifySms === true;
      const notifyEmail = body.notifyEmail === true;
      // Confirmations to the passenger need somewhere to send them
      if (notifyTarget === "passenger" && notifySms && !phone) {
        return json(400, { success: false, error: "Add a mobile number to send confirmations by SMS" });
      }
      if (notifyTarget === "passenger" && notifyEmail && !email) {
        return json(400, { success: false, error: "Add an email address to send confirmations by email" });
      }
      const newName = typeof body.name === "string" ? body.name.trim() : "";
      if (body.name != null && (!newName || newName.length > 80)) {
        return json(400, { success: false, error: "Enter a name" });
      }
      const newGrp = typeof body.grp === "string" ? body.grp.trim() : "";
      if (newGrp && groupScope && groupScope.length > 0 && !groupScope.includes(newGrp)) {
        return json(403, { success: false, error: "You cannot move someone to that group" });
      }
      if (newName) {
        const { data: clash } = await supabase
          .from("corporate_passengers")
          .select("id")
          .eq("corporate", corporate)
          .eq("name", newName)
          .neq("id", id)
          .maybeSingle();
        if (clash) return json(400, { success: false, error: `${newName} is already on the list` });
      }
      const { error: updError } = await supabase
        .from("corporate_passengers")
        .update({
          ...(newName ? { name: newName } : {}),
          ...(newGrp ? { grp: newGrp } : {}),
          ...(body.isGroup != null ? { is_group: body.isGroup === true } : {}),
          phone,
          email,
          notify_sms: notifySms,
          notify_email: notifyEmail,
          notify_target: notifyTarget,
        })
        .eq("id", id)
        .eq("corporate", corporate);
      if (updError) throw updError;
      return json(200, { success: true });
    }

    if (action === "address_delete") {
      const id = typeof body.id === "string" && body.id ? body.id : "";
      if (!id) return json(400, { success: false, error: "Invalid address" });
      /*
       * A personal address belongs to the person it is saved against, so a
       * limited assistant may only delete one of their own people's. Reading
       * the address book is already scoped this way in the policy, and this
       * runs as the service role, which the policy does not apply to: without
       * this, the one path that could not show an executive's home address
       * could still delete it.
       */
      const { data: addr } = await supabase
        .from("corporate_addresses")
        .select("passenger_id")
        .eq("id", id)
        .eq("corporate", corporate)
        .maybeSingle();
      if (!addr) return json(400, { success: false, error: "Invalid address" });
      if (addr.passenger_id) {
        const visible = await scopedPassengers("id");
        if (!visible.some((r) => r.id === addr.passenger_id)) {
          return json(400, { success: false, error: "Invalid address" });
        }
      }
      const { error: delError } = await supabase
        .from("corporate_addresses")
        .delete()
        .eq("id", id)
        .eq("corporate", corporate);
      if (delError) throw delError;
      return json(200, { success: true });
    }

    // --- Match-day schedule: every desk booking for a date, with live
    // driver and vehicle details from Dispatch where allocated ---
    // The desk's recent requests: everyone's, not just the caller's, within
    // what the caller may see. Amend and cancel work from this list.
    if (action === "recent") {
      const { data: rows, error: recentError } = await supabase
        .from("bookings")
        .select(
          "reference, travel_date, vehicle, name, status, collection_at, pickup, dropoff, via, stops, journey_type, as_directed_hours, bags, notes, children, client_car, user_id, created_at, driver_status, driver_lat, driver_lng, driver_position_at"
        )
        .eq("corporate", corporate)
        .order("created_at", { ascending: false })
        .limit(40);
      if (recentError) throw recentError;
      const visible = (rows ?? []).filter(rowVisible).slice(0, 15);
      // Who keyed each one, so colleagues know who to ask
      const bookerIds = [...new Set(visible.map((r) => r.user_id).filter(Boolean))] as string[];
      const { data: bookers } = bookerIds.length
        ? await supabase.from("profiles").select("id, full_name").in("id", bookerIds)
        : { data: [] as { id: string; full_name: string }[] };
      const bookerName = new Map((bookers ?? []).map((b) => [b.id as string, (b.full_name as string) || ""]));
      return json(200, {
        success: true,
        recent: visible.map((r) => ({
          ...r,
          booked_by: r.user_id ? bookerName.get(r.user_id as string) || "" : "",
          mine: r.user_id === userData.user.id,
        })),
      });
    }

    if (action === "schedule") {
      const d = typeof body.date === "string" ? body.date.trim() : "";
      const dTo = typeof body.dateTo === "string" && body.dateTo.trim() ? body.dateTo.trim() : d;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !/^\d{4}-\d{2}-\d{2}$/.test(dTo)) {
        return json(400, { success: false, error: "Invalid date" });
      }
      if (dTo < d) {
        return json(400, { success: false, error: "The end date is before the start date" });
      }
      const spanDays = Math.round((Date.parse(dTo) - Date.parse(d)) / 86400000) + 1;
      if (spanDays > 31) {
        return json(400, { success: false, error: "Choose a range of 31 days or fewer" });
      }
      const dayStart = londonMidnightUtc(d);
      const dayEnd = londonMidnightUtc(
        new Date(Date.parse(dTo) + 86400000).toISOString().slice(0, 10)
      );
      /**
       * The columns are assembled at run time, so the library cannot read
       * them and types each row as an error object. This is what the desk
       * actually reads off a row.
       */
      interface ScheduleRow {
        reference?: string | null;
        status?: string | null;
        name?: string | null;
        [column: string]: unknown;
      }
      const schedule = (select: string) =>
        supabase
          .from("bookings")
          .select(select)
          .eq("corporate", corporate)
          .gte("collection_at", dayStart)
          .lt("collection_at", dayEnd)
          .order("collection_at")
          .returns<ScheduleRow[]>();
      const columns =
        "reference, name, vehicle, passengers, collection_at, pickup, dropoff, via, stops, status, notes, children, client_car, driver_status, status_checked_at, driver_id, driver_name, vehicle_registration";
      // Columns that arrive with their own migration, which can land after
      // this function does: whether the chauffeur has said they are up, and
      // the chauffeur's number. A desk that cannot see one of them must still
      // see the day, so they are dropped in turn rather than failing the view.
      let rows: ScheduleRow[] | null = null;
      let schedError: { message?: string } | null = null;
      for (const extra of [
        "chauffeur_ack_at, chauffeur_ack, driver_mobile",
        "chauffeur_ack_at, chauffeur_ack",
        "",
      ]) {
        const attempt = await schedule(extra ? `${columns}, ${extra}` : columns);
        rows = attempt.data;
        schedError = attempt.error;
        if (!attempt.error) break;
      }
      if (schedError) throw schedError;
      let active = (rows ?? []).filter(
        (r) => r.status !== "Failed" && r.status !== "Cancelled"
      );

      // A limited assistant sees only journeys made up of their own people
      active = active.filter(rowVisible);

      const live: Record<string, unknown> = {};
      const askedTooRecently = Date.now() - HOLD_IF_ASKED_WITHIN_MS;
      const refs = active
        .filter((r) => {
          const t = r.status_checked_at ? Date.parse(String(r.status_checked_at)) : NaN;
          return Number.isNaN(t) || t < askedTooRecently;
        })
        .map((r) => r.reference as string)
        .filter(Boolean);

      // The chauffeur's number as we hold it ourselves.
      //
      // Dispatch sends no Driver object until a job has been dispatched to a
      // chauffeur, and a match day schedule is printed well before that, so
      // waiting on Dispatch for the number leaves the column blank on exactly
      // the sheet that needs it. We use the number Dispatch gave us when it
      // last told us, and failing that the number on the chauffeur's own
      // profile, which is the one our office holds.
      const driverIds = [
        ...new Set(active.map((r) => r.driver_id as string | null).filter(Boolean)),
      ] as string[];
      const { data: driverProfiles } = driverIds.length
        ? await supabase.from("profiles").select("id, phone").in("id", driverIds)
        : { data: [] as { id: string; phone: string | null }[] };
      const profilePhone = new Map(
        (driverProfiles ?? []).map((p) => [p.id as string, (p.phone as string | null) ?? ""])
      );
      const heldMobile = (r: ScheduleRow | undefined) =>
        !r
          ? ""
          : ((r.driver_mobile as string | null) ?? "") ||
            (r.driver_id ? profilePhone.get(r.driver_id as string) ?? "" : "");
      const rowOf = new Map(active.map((r) => [r.reference as string, r]));

      // A booking held back answers from the chauffeur saved on it, so the
      // desk does not see TBC for a car that has a chauffeur on it. fromSaved
      // marks it as not a live answer; a live answer, below, replaces it.
      const fromSavedRow = (r: ScheduleRow) => ({
        bookingStatus: r.status ?? null,
        driverName: (r.driver_name as string | null) ?? "",
        driverMobile: heldMobile(r),
        vehicleDescription: "",
        vehicleRegistration: (r.vehicle_registration as string | null) ?? "",
        fromSaved: true,
      });
      for (const r of active) {
        const reference = r.reference as string;
        if (!reference || refs.includes(reference)) continue;
        live[reference] = fromSavedRow(r);
      }
      if (refs.length > 0) {
        try {
          const statusAuth = transferAuth(DISPATCH_TRANSFER_API_KEY, DISPATCH_TRANSFER_REFERENCE);
          const statusRes = await fetch(
            statusTransferUrl(DISPATCH_TRANSFER_REFERENCE),
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Basic ${statusAuth}`,
              },
              body: JSON.stringify({ Bookings: refs.map((reference) => ({ Reference: reference })) }),
            }
          );
          if (!statusRes.ok) {
            // Told to wait, or Dispatch falling over: no answer, so the desk
            // shows what we saved rather than TBC, and nothing is stamped, as
            // a stamp would hold the next real attempt back for no reason
            console.error("Dispatch day view status HTTP", statusRes.status, await statusRes.text());
            for (const r of active) {
              const reference = r.reference as string;
              if (reference && refs.includes(reference)) live[reference] = fromSavedRow(r);
            }
          } else {
            // Record the asking, so the sweep and the chauffeur's app stand aside
            await supabase
              .from("bookings")
              .update({ status_checked_at: new Date().toISOString() })
              .in("reference", refs);
          }
          if (statusRes.ok) {
            const statusData = await statusRes.json();
            const statusResult = Array.isArray(statusData?.Result) ? statusData.Result[0] : statusData;
            const dayCheckStatus = statusResult?.CheckStatus ?? statusResult?.TransferStatus ?? null;
            if (dayCheckStatus === "Failed") {
              console.error("Dispatch refused the day view status check:", statusResult?.Message ?? null, JSON.stringify(refs));
              // A refusal is no answer, so the bookings asked about show what
              // we saved, as a held one does, rather than TBC. A live answer
              // below still replaces it.
              for (const r of active) {
                const reference = r.reference as string;
                if (reference && refs.includes(reference)) live[reference] = fromSavedRow(r);
              }
            }
            for (const b of Array.isArray(statusResult?.Bookings) ? statusResult.Bookings : []) {
              if (!b?.Reference) continue;
              live[b.Reference] = {
                bookingStatus: b?.BookingStatus ?? null,
                driverName: b?.Driver?.Name ?? "",
                // Dispatch's number while it has one, ours the rest of the
                // time, so the column is never blank for a chauffeur we can
                // reach by either route
                driverMobile: (b?.Driver?.Mobile ?? "") || heldMobile(rowOf.get(b.Reference)),
                vehicleDescription: b?.Vehicle?.Description ?? "",
                vehicleRegistration: b?.Vehicle?.Registration ?? "",
              };
            }
          }
        } catch (statusErr) {
          console.error("Schedule status enrich failed:", statusErr);
        }
      }

      return json(200, {
        success: true,
        schedule: active.map((r) => ({ ...r, live: live[r.reference as string] ?? null })),
      });
    }

    if (action !== "submit") {
      return json(400, { success: false, error: "Unknown action" });
    }

    // Rate limiting (submissions only)
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
               req.headers.get("cf-connecting-ip") || "unknown";
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const { count } = await supabase
      .from("rate_limits")
      .select("*", { count: "exact", head: true })
      .eq("ip_address", ip)
      .eq("endpoint", "corporate-booking")
      .gte("created_at", oneHourAgo);
    if ((count ?? 0) >= MAX_REQUESTS_PER_HOUR) {
      return json(429, { success: false, error: "Too many requests. Please try again later." });
    }
    await supabase.from("rate_limits").insert({ ip_address: ip, endpoint: "corporate-booking" });

    // --- Validate the request ---
    const travelDate = typeof body.travelDate === "string" ? body.travelDate.trim() : "";
    const dateMatch = travelDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!dateMatch) {
      return json(400, { success: false, error: "Invalid travel date" });
    }
    const [, year, month, day] = dateMatch;
    const monthName = dispatchMonthNames[Number(month) - 1];
    if (!monthName) {
      return json(400, { success: false, error: "Invalid travel date" });
    }

    const cars: CarRequest[] = Array.isArray(body.cars) ? body.cars : [];
    if (cars.length < 1 || cars.length > MAX_CARS) {
      return json(400, { success: false, error: `Requests must contain 1 to ${MAX_CARS} cars` });
    }

    // Amending? Reuse the original reference so Dispatch overwrites the
    // booking. Amendments are per car: exactly one car, owned by the caller.
    const amendReference =
      typeof body.amendReference === "string" && body.amendReference ? body.amendReference : null;

    /*
     * Who is being invoiced for this one.
     *
     * The desk books for people whose travel is sometimes the club's and
     * sometimes their own, and until now which it was got settled by Accounts
     * weeks later from what the office remembered. The person booking it
     * knows, so they are asked.
     *
     * 'club' when nothing is said, because that is what a club desk booking
     * normally is, and because defaulting the other way would quietly start
     * invoicing players for journeys the club has always paid for.
     */
    const payer = body.payer === "passenger" ? "passenger" : "club";
    if (amendReference) {
      if (cars.length !== 1) {
        return json(400, { success: false, error: "Amendments cover one car at a time" });
      }
      const { data: existing } = await supabase
        .from("bookings")
        .select("reference, user_id, corporate, status, name")
        .eq("reference", amendReference)
        .maybeSingle();
      // The booking belongs to the desk: any colleague who may see it may change it
      if (!existing || existing.corporate !== corporate || !rowVisible(existing)) {
        return json(403, { success: false, error: "Booking not found" });
      }
      if (existing.status === "Cancelled") {
        return json(400, { success: false, error: "This booking is cancelled. Please request a new car." });
      }
    }

    // Passenger names must come from this desk's approved list
    const allowedRows = await scopedPassengers("name");
    const allowedNames = new Set(allowedRows.map((r) => r.name as string));

    // Each car becomes an ordered stop list, whether the desk sent the
    // multi-stop shape or the older single-leg one
    const journeys: {
      stops: Stop[];
      manifest: string[];
      peak: number;
      sizes: Map<string, number>;
      asDirected: boolean;
      asDirectedHours: number;
      bags: number;
      children: Child[];
      clientCar: ClientCar | null;
    }[] = [];

    for (const [i, car] of cars.entries()) {
      const label = `Car ${i + 1}`;
      if (!car || typeof car !== "object") {
        return json(400, { success: false, error: `${label}: invalid` });
      }
      const capacity = CAPACITY[car.vehicle];
      if (!capacity) {
        return json(400, { success: false, error: `${label}: invalid vehicle` });
      }
      if (typeof car.time !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(car.time)) {
        return json(400, { success: false, error: `${label}: invalid pickup time` });
      }
      if (car.notes != null && (typeof car.notes !== "string" || car.notes.length > 500)) {
        return json(400, { success: false, error: `${label}: notes too long` });
      }

      const children = parseChildren(car.children);
      const clientCar = car.vehicle === CLIENT_CAR ? parseClientCar(car.clientCar) : null;
      if (car.vehicle === CLIENT_CAR && !clientCar) {
        return json(400, { success: false, error: `${label}: give the client's car make, model and registration` });
      }

      const asDirected = car.asDirected === true;
      const asDirectedHours = asDirected ? Number(car.asDirectedHours) : 0;
      if (asDirected && (!Number.isFinite(asDirectedHours) || asDirectedHours < 1 || asDirectedHours > 24)) {
        return json(400, { success: false, error: `${label}: choose how many hours the car is needed for` });
      }

      // Nothing entered is zero, which is also what "no cases" looks like.
      // Neither is worth refusing a booking over, so it is bounded, not judged.
      const bags = Math.min(Math.max(Math.trunc(Number(car.bags) || 0), 0), MAX_BAGS);

      const rawStops: unknown[] = Array.isArray(car.stops) && car.stops.length > 0
        ? car.stops
        : [
            { type: "pickup", address: car.pickup, passengers: car.passengers, greyTarmac: false },
            { type: "dropoff", address: car.destination, passengers: [], greyTarmac: car.greyTarmac === true },
          ];

      const minStops = asDirected ? 1 : 2;
      if (rawStops.length < minStops || rawStops.length > MAX_STOPS) {
        return json(400, {
          success: false,
          error: asDirected
            ? `${label}: an as directed car needs at least a collection`
            : `${label}: a journey needs 2 to ${MAX_STOPS} stops`,
        });
      }

      const stops: Stop[] = [];
      for (const [s, raw] of rawStops.entries()) {
        const at = `${label}, stop ${s + 1}`;
        const r = raw as Record<string, unknown>;
        if (!r || typeof r !== "object") {
          return json(400, { success: false, error: `${at}: invalid` });
        }
        const address = typeof r.address === "string" ? r.address.trim() : "";
        if (!address || address.length > 200) {
          return json(400, { success: false, error: `${at}: enter an address` });
        }
        const passengers = Array.isArray(r.passengers) ? r.passengers : [];
        for (const p of passengers) {
          if (typeof p !== "string" || !allowedNames.has(p)) {
            return json(400, { success: false, error: `${at}: unrecognised passenger` });
          }
        }
        if (new Set(passengers as string[]).size !== passengers.length) {
          return json(400, { success: false, error: `${at}: duplicate passenger` });
        }
        if (r.greyTarmac != null && typeof r.greyTarmac !== "boolean") {
          return json(400, { success: false, error: `${at}: invalid grey tarmac flag` });
        }
        const counts: Record<string, number> = {};
        if (r.counts && typeof r.counts === "object") {
          for (const [name, n] of Object.entries(r.counts as Record<string, unknown>)) {
            const size = Math.floor(Number(n));
            if (Number.isFinite(size) && size > 0) counts[name] = size;
          }
        }
        const stopTime =
          typeof r.time === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(r.time) ? r.time : "";
        stops.push({
          type: r.type === "dropoff" ? "dropoff" : "pickup",
          address,
          ...(stopTime ? { time: stopTime } : {}),
          passengers: passengers as string[],
          counts,
          greyTarmac: r.greyTarmac === true,
        });
      }

      if (stops[0].type !== "pickup") {
        return json(400, { success: false, error: `${label}: the first stop must be a pick up` });
      }
      if (!asDirected && stops[stops.length - 1].type !== "dropoff") {
        return json(400, { success: false, error: `${label}: the last stop must be a drop off` });
      }
      if (stops.some((s) => s.greyTarmac && s.type !== "dropoff")) {
        return json(400, {
          success: false,
          error: `${label}: Grey Tarmac applies to a drop off, not a pick up`,
        });
      }

      const walked = walkStops(stops, capacity, asDirected);
      if ("error" in walked) {
        return json(400, { success: false, error: `${label}, ${walked.error}` });
      }
      journeys.push({
        stops,
        manifest: walked.manifest,
        peak: walked.peak,
        sizes: walked.sizes,
        asDirected,
        asDirectedHours,
        bags,
        children,
        clientCar,
      });
    }

    // Grey tarmac is a home match-day arrangement: the destination must be a
    // saved front-entrance address and the date must be a home fixture. Desks
    // with no fixture list yet are not held to the fixture half of the rule.
    if (journeys.some((j) => j.stops.some((s) => s.greyTarmac))) {
      const { data: fixtureRows } = await supabase
        .from("fixtures")
        .select("is_home, kickoff_utc")
        .eq("corporate", corporate);
      const hasFixtures = (fixtureRows ?? []).length > 0;
      const isHomeMatchDay = (fixtureRows ?? []).some(
        (f) =>
          f.is_home &&
          new Date(f.kickoff_utc as string).toLocaleDateString("en-CA", {
            timeZone: "Europe/London",
          }) === travelDate
      );

      if (hasFixtures && !isHomeMatchDay) {
        return json(400, {
          success: false,
          error: "Grey Tarmac drop off applies on home match days only",
        });
      }
    }

    const bookerName = (profile.full_name || "Travel Desk").trim();
    const bookerPhone = (profile.phone || "").trim();
    const bookerEmail = (profile.email || "").trim() || userData.user.email || "";
    const requestId = Date.now();
    const deskName = corporate.toUpperCase();

    // --- Build one Dispatch transfer carrying every car ---
    const dispatchAddress = (raw: string) => {
      const { line1, town, postcode } = splitAddress(raw);
      return {
        Line1: line1,
        Line2: "",
        Town: town,
        Postcode: postcode,
        Country: "United Kingdom",
      };
    };

    const dispatchBookings = cars.map((car, i) => {
      const journey = journeys[i];
      const { stops, manifest, peak, sizes, asDirected, asDirectedHours, bags } = journey;
      const labelled = manifest.map((n) => withCount(n, sizes));
      const reference = amendReference ?? `APEXIA-${deskName}-${requestId}-C${i + 1}`;
      const last = stops[stops.length - 1];
      const endsWithDropoff = last?.type === "dropoff";
      // An as-directed car has no fixed destination, so everything after the
      // collection rides as a stop en route
      const viaStops = asDirected && !endsWithDropoff ? stops.slice(1) : stops.slice(1, -1);
      const anyGrey = stops.some((s) => s.greyTarmac);
      return {
        Reference: reference,
        CollectionDateTime: `${day}-${monthName}-${year} ${car.time}`,
        NumPassengers: peak,
        PassengerName: manifest[0],
        PassengerPhoneNumber: bookerPhone,
        PassengerMobileNumber: bookerPhone,
        PassengerEmailAddress: bookerEmail || "info@apexiavip.com",
        BookingClass: vehicleToBookingClass[car.vehicle] || "Executive",
        NumSuitcases: bags,
        // "Website" is the source the booking system recognises; desk bookings
        // sent an unrecognised source and landed as quotations
        BookedBy: "Website",
        BookingNotes: [
          // First, and only when it is not the club, because every desk
          // journey before this one was the club's and silence has to keep
          // meaning that. Who the passenger is follows a few lines down.
          payer === "passenger" ? "INVOICE THE PASSENGER, NOT THE CLUB." : "",
          anyGrey ? "GREY TARMAC DROP OFF (front entrance)." : "",
          asDirected ? `AS DIRECTED: car at disposal for ${asDirectedHours} hours.` : "",
          journey.clientCar
            ? `${describeClientCar(journey.clientCar)}`
            : `VEHICLE: ${car.vehicle.toUpperCase()}.`,
          journey.children.length > 0 ? `CHILDREN: ${describeChildren(journey.children)}.` : "",
          `${deskName} Travel Desk request (car ${i + 1} of ${cars.length}), booked by ${bookerName}.`,
          `Passengers: ${labelled.join(", ")}.`,
          `Route: ${describeRoute(stops, sizes)}.`,
          car.notes?.trim() ? `Notes: ${car.notes.trim()}` : "",
        ].filter(Boolean).join(" "),
        AsDirected: asDirected ? "T" : "F",
        ...(asDirected
          ? { AsDirectedTime: asDirectedHours * 60, AsDirectedMileage: 0 }
          : {}),
        PickUpAddress: dispatchAddress(stops[0].address),
        ...(endsWithDropoff
          ? { DropOffAddress: dispatchAddress(last.address) }
          : {}),
        // Everything between the first and last stop rides as a via address
        ...Object.fromEntries(
          viaStops
            .slice(0, 10)
            .map((s, n) => [`ViaAddress${n + 1}`, dispatchAddress(s.address)])
        ),
      };
    });

    // Store each car against the booker so it shows in the portal history
    const carRowValues = cars.map((car, i) => {
      const journey = journeys[i];
      const { stops, manifest, peak, sizes, asDirected, asDirectedHours, bags } = journey;
      const last = stops[stops.length - 1];
      const endsWithDropoff = last?.type === "dropoff";
      const viaStops = asDirected && !endsWithDropoff ? stops.slice(1) : stops.slice(1, -1);
      return {
        name: manifest.map((n) => withCount(n, sizes)).join(", "),
        email: bookerEmail,
        phone: bookerPhone,
        travel_date: `${day}-${monthName}-${year} ${car.time}`,
        vehicle: car.vehicle,
        passengers: peak,
        bags,
        // A time typed at the desk means the time here. Without a zone the
        // server read it as UTC, putting every car an hour late all summer.
        collection_at: ukWallClockUtc(travelDate, car.time).toISOString(),
        pickup: { line1: stops[0].address, town: "", postcode: "" },
        dropoff: {
          line1: endsWithDropoff
            ? last.address
            : `As directed (${asDirectedHours} hours)`,
          town: "",
          postcode: "",
          // Any front-entrance stop marks the car, so it stands out on the sheet
          ...(stops.some((s) => s.greyTarmac) ? { grey_tarmac: true } : {}),
        },
        journey_type: journey.clientCar ? "client_car" : asDirected ? "hourly" : "destination",
        as_directed_hours: asDirected ? asDirectedHours : null,
        notes: car.notes?.trim() || null,
        children: journey.children.length > 0 ? journey.children : null,
        client_car: journey.clientCar,
        via:
          viaStops.length > 0
            ? viaStops.map((s) => ({ line1: s.address, town: "", postcode: "" }))
            : null,
        stops,
      };
    });
    if (!amendReference) {
      const { error: dbError } = await supabase.from("bookings").insert(
        carRowValues.map((values, i) => ({
          ...values,
          user_id: userData.user.id,
          reference: dispatchBookings[i].Reference,
          corporate,
          payer,
          status: "Requested",
        }))
      );
      if (dbError) {
        console.error("DB insert error:", dbError);
      }
    }

    const dispatchAuth = transferAuth(DISPATCH_TRANSFER_API_KEY, DISPATCH_TRANSFER_REFERENCE);
    const dispatchUrl = bookingTransferUrl(DISPATCH_TRANSFER_REFERENCE);

    let transferFailureMessage: string | null = null;
    const failedReferences: string[] = [];
    const confirmedReferences: string[] = [];

    try {
      const dispatchRes = await fetch(dispatchUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Basic ${dispatchAuth}`,
        },
        body: JSON.stringify({ Bookings: dispatchBookings }),
      });
      const dispatchData = await dispatchRes.json();
      console.log("Dispatch API response:", JSON.stringify(dispatchData));

      const dispatchResult = Array.isArray(dispatchData?.Result) ? dispatchData.Result[0] : dispatchData;
      const resultBookings: Array<Record<string, unknown>> = Array.isArray(dispatchResult?.Bookings)
        ? dispatchResult.Bookings
        : [];

      if (!dispatchRes.ok) {
        transferFailureMessage = `Dispatch API returned HTTP ${dispatchRes.status}`;
      } else if (dispatchResult?.TransferStatus === "Failed") {
        transferFailureMessage = dispatchResult?.Message || "Dispatch transfer failed";
      } else {
        for (const dispatchBooking of dispatchBookings) {
          const match = resultBookings.find(
            (b) => b.BookingReference === dispatchBooking.Reference || b.Reference === dispatchBooking.Reference
          ) ?? resultBookings[dispatchBookings.indexOf(dispatchBooking)];
          if (!match || match.Status === "Failed") {
            // No acknowledgement means no booking, whatever we hoped
            failedReferences.push(dispatchBooking.Reference);
          } else {
            confirmedReferences.push(dispatchBooking.Reference);
            const carIndex = dispatchBookings.indexOf(dispatchBooking);
            await supabase
              .from("bookings")
              .update({
                // An accepted amendment writes the new details over our record
                ...(amendReference ? carRowValues[carIndex] : {}),
                ...(match?.AssignedBookingID != null
                  ? {
                      assigned_booking_id: match.AssignedBookingID as number,
                      assigned_reference: (match?.AssignedBookingReference as string | undefined) ?? null,
                    }
                  : {}),
                status: "Confirmed",
              })
              .eq("reference", dispatchBooking.Reference);
          }
        }
      }
    } catch (dispatchErr) {
      console.error("Dispatch API call failed:", dispatchErr);
      transferFailureMessage = "Dispatch API call failed";
    }

    if (transferFailureMessage) {
      failedReferences.push(...dispatchBookings.map((b) => b.Reference));
    }
    // A failed amendment leaves the original booking standing untouched
    if (failedReferences.length > 0 && !amendReference) {
      await supabase.from("bookings").update({ status: "Failed" }).in("reference", failedReferences);
    }

    // --- One ops summary email for the whole request ---
    const carRows = cars.map((car, i) => {
      const { stops, manifest, peak, sizes } = journeys[i];
      const routeHtml = stops
        .map(
          (s, n) =>
            `<div style="margin-bottom: 3px;"><span style="color: #8a8070;">${n + 1}.</span> <strong>${
              s.type === "pickup" ? "Pick up" : "Drop off"
            }</strong> ${sanitize(
              s.passengers.length > 0
                ? s.passengers.map((n) => withCount(n, sizes)).join(", ")
                : s.type === "dropoff"
                  ? "all remaining"
                  : ""
            )} at ${sanitize(s.address)}${
              s.greyTarmac ? ' <strong style="color: #e0c341;">[GREY TARMAC]</strong>' : ""
            }</div>`
        )
        .join("");
      return `
      <tr>
        <td style="padding: 10px 8px; border-bottom: 1px solid #2a2a2a; vertical-align: top;">${i + 1}</td>
        <td style="padding: 10px 8px; border-bottom: 1px solid #2a2a2a; vertical-align: top;">${sanitize(car.time)}</td>
        <td style="padding: 10px 8px; border-bottom: 1px solid #2a2a2a; vertical-align: top;">${sanitize(car.vehicle)} (${peak} up)${
          journeys[i].clientCar
            ? `<div style="color: #e0c341; margin-top: 4px;">${sanitize(journeys[i].clientCar!.make_model)} ${sanitize(journeys[i].clientCar!.registration)}${journeys[i].clientCar!.client_travelling ? "" : " (move only)"}</div>`
            : ""
        }${
          journeys[i].children.length > 0
            ? `<div style="color: #e0c341; margin-top: 4px;">${sanitize(describeChildren(journeys[i].children))}</div>`
            : ""
        }</td>
        <td style="padding: 10px 8px; border-bottom: 1px solid #2a2a2a; vertical-align: top;">${sanitize(manifest.map((n) => withCount(n, sizes)).join(", "))}</td>
        <td style="padding: 10px 8px; border-bottom: 1px solid #2a2a2a; vertical-align: top;">${routeHtml}</td>
        <td style="padding: 10px 8px; border-bottom: 1px solid #2a2a2a; vertical-align: top;">${sanitize(car.notes?.trim() || "")}</td>
      </tr>`;
    }).join("");

    const htmlBody = `
      <div style="font-family: 'Helvetica Neue', sans-serif; max-width: 720px; margin: 0 auto; background: #0a0a0a; color: #e0d5c4; padding: 40px;">
        <h1 style="font-size: 22px; font-weight: 300; letter-spacing: 0.1em; border-bottom: 1px solid #2a2a2a; padding-bottom: 20px; color: #b89b5e;">
          ${deskName} Travel Desk: ${
            amendReference
              ? `booking AMENDED (${sanitize(amendReference)})`
              : `${cars.length} car${cars.length === 1 ? "" : "s"} requested`
          }
        </h1>
        <p style="color: #8a8070; font-size: 13px;">
          Travel date: <strong style="color: #e0d5c4;">${day}-${monthName}-${year}</strong>
          &nbsp;|&nbsp; Booked by: <strong style="color: #e0d5c4;">${sanitize(bookerName)}</strong>
          ${bookerPhone ? `&nbsp;|&nbsp; ${sanitize(bookerPhone)}` : ""}
          ${failedReferences.length > 0 ? `<br/><strong style="color: #d06060;">WARNING: ${failedReferences.length} car(s) failed to transfer to Dispatch and need manual entry.</strong>` : ""}
        </p>
        <table style="width: 100%; margin-top: 16px; border-collapse: collapse; font-size: 13px;">
          <tr style="color: #8a8070; font-size: 11px; text-transform: uppercase; letter-spacing: 0.12em; text-align: left;">
            <th style="padding: 8px;">#</th><th style="padding: 8px;">Time</th><th style="padding: 8px;">Vehicle</th>
            <th style="padding: 8px;">Passengers</th><th style="padding: 8px;">Route</th><th style="padding: 8px;">Notes</th>
          </tr>
          ${carRows}
        </table>
      </div>
    `;

    // Whether the office was told. A desk booking that reaches nobody must not
    // be reported to the assistant as done.
    let officeTold = false;
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${RESEND_API_KEY}`,
        },
        body: JSON.stringify({
          from: "Apexia VIP <info@apexiavip.com>",
          to: ["info@apexiavip.com"],
          subject: `${
            amendReference && failedReferences.length > 0 ? "ACTION NEEDED - " : ""
          }${deskName} Travel Desk: ${
            amendReference ? "booking AMENDED" : `${cars.length} car(s)`
          } for ${day}-${monthName}-${year}${
            failedReferences.length > 0
              ? amendReference
                ? " (APPLY THIS CHANGE BY HAND)"
                : " (TRANSFER FAILED)"
              : ""
          }`,
          html: htmlBody,
          ...(bookerEmail ? { reply_to: bookerEmail } : {}),
        }),
      });
      if (res.ok) officeTold = true;
      else console.error("Resend API error:", res.status, await res.text());
    } catch (emailErr) {
      console.error("Ops email failed:", emailErr);
    }

    // --- Passenger confirmations, per their own preferences ---
    if (confirmedReferences.length > 0) {
      try {
        const contactRows = await scopedPassengers(
          "name, phone, email, notify_sms, notify_email, notify_target"
        );
        const contacts = new Map(contactRows.map((r) => [r.name as string, r]));

        for (const [i, journey] of journeys.entries()) {
          const car = cars[i];
          if (!confirmedReferences.includes(dispatchBookings[i].Reference)) continue;
          const when = `${day}-${monthName}-${year} at ${car.time}`;
          // An amendment must not read like a brand new car
          const lead = amendReference ? "Updated booking" : "Car confirmed";

          for (const name of journey.manifest) {
            const c = contacts.get(name);
            if (!c) continue;
            if (c.notify_sms !== true && c.notify_email !== true) continue;

            // Where this passenger gets on and off
            const boarding = journey.stops.find(
              (s) => s.type === "pickup" && s.passengers.includes(name)
            );
            const setDown = journey.stops.find(
              (s) =>
                s.type === "dropoff" &&
                (s.passengers.length === 0 || s.passengers.includes(name))
            );
            const toBooker = c.notify_target === "booker";
            const line =
              `${name}: car on ${when} from ${boarding?.address ?? stopsFallback(journey)}` +
              `${setDown ? ` to ${setDown.address}` : ""}. ${car.vehicle}.`;

            const smsTo = toBooker ? bookerPhone : ((c.phone as string) || "");
            const emailTo = toBooker ? bookerEmail : ((c.email as string) || "");

            if (c.notify_sms === true && smsTo) {
              await trySendSms(
                smsTo,
                `APEXIA VIP - ${lead}. ${line} Booked by ${bookerName}. Any changes, contact your travel desk.`
              );
            }
            if (c.notify_email === true && emailTo) {
              await fetch("https://api.resend.com/emails", {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  Authorization: `Bearer ${RESEND_API_KEY}`,
                },
                body: JSON.stringify({
                  from: "Apexia VIP <info@apexiavip.com>",
                  to: [emailTo],
                  subject: `${lead}: ${when}`,
                  html: `
                    <div style="font-family: 'Helvetica Neue', sans-serif; max-width: 520px; margin: 0 auto; background: #0a0a0a; color: #e0d5c4; padding: 40px;">
                      <p style="color: #b89b5e; font-size: 12px; text-transform: uppercase; letter-spacing: 0.3em;">Apexia VIP</p>
                      <h1 style="font-size: 20px; font-weight: 300; letter-spacing: 0.08em;">${amendReference ? "Your booking has been updated" : "Your car is confirmed"}</h1>
                      <p style="font-size: 14px; color: #8a8070; line-height: 1.8;">
                        <strong style="color: #e0d5c4;">${sanitize(name)}</strong><br/>
                        ${sanitize(when)}<br/>
                        From ${sanitize(boarding?.address ?? "")}${setDown ? ` to ${sanitize(setDown.address)}` : ""}<br/>
                        Vehicle: ${sanitize(car.vehicle)}<br/>
                        Booked by ${sanitize(bookerName)}
                      </p>
                      <p style="font-size: 11px; color: #8a8070;">Any changes, please contact your travel desk. All journeys are handled with complete discretion.</p>
                    </div>
                  `,
                }),
              });
            }
          }
        }
      } catch (notifyErr) {
        // Confirmations must never fail a booking that is already placed
        console.error("Passenger confirmations failed:", notifyErr);
      }
    }

    // The assistant who arranged it gets their own confirmation: they only had
    // an on-screen message before, with nothing to keep or forward
    if (bookerEmail && confirmedReferences.length > 0) {
      try {
        await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${RESEND_API_KEY}`,
          },
          body: JSON.stringify({
            from: "Apexia VIP <info@apexiavip.com>",
            to: [bookerEmail],
            subject: `${amendReference ? "Booking updated" : "Booking confirmed"}: ${
              cars.length
            } car${cars.length === 1 ? "" : "s"} on ${day}-${monthName}-${year}`,
            html: `
              <div style="font-family: 'Helvetica Neue', sans-serif; max-width: 640px; margin: 0 auto; background: #0a0a0a; color: #e0d5c4; padding: 40px;">
                <p style="color: #b89b5e; font-size: 12px; text-transform: uppercase; letter-spacing: 0.3em;">Apexia VIP</p>
                <h1 style="font-size: 20px; font-weight: 300; letter-spacing: 0.08em;">
                  ${amendReference ? "Your booking has been updated" : "Your cars are confirmed"}
                </h1>
                <p style="font-size: 13px; color: #8a8070;">
                  ${sanitize(bookerName)}, here is what we have for
                  <strong style="color: #e0d5c4;">${day}-${monthName}-${year}</strong>.
                  Our team will confirm each chauffeur and vehicle nearer the time, and you
                  will be texted when each car is on its way.
                </p>
                <table style="width: 100%; margin-top: 16px; border-collapse: collapse; font-size: 13px;">
                  ${cars
                    .map((car, i) => {
                      const { stops, manifest, sizes, asDirected, asDirectedHours } = journeys[i];
                      return `
                      <tr><td style="padding: 14px 0 4px; color: #b89b5e; font-size: 12px; letter-spacing: 0.1em;">
                        CAR ${i + 1} &nbsp;|&nbsp; ${sanitize(car.time)} &nbsp;|&nbsp; ${sanitize(car.vehicle)}${
                        asDirected ? ` &nbsp;|&nbsp; as directed, ${asDirectedHours} hours` : ""
                      }
                      </td></tr>
                      <tr><td style="padding: 0 0 4px;">${sanitize(
                        manifest.map((n) => withCount(n, sizes)).join(", ")
                      )}</td></tr>
                      <tr><td style="padding: 0 0 10px; color: #8a8070; line-height: 1.7;">${stops
                        .map(
                          (s, n) =>
                            `${n + 1}. ${s.time ? `${sanitize(s.time)} ` : ""}${
                              s.type === "pickup" ? "Pick up" : "Drop off"
                            } ${sanitize(
                              s.passengers.length > 0
                                ? s.passengers.map((x) => withCount(x, sizes)).join(", ")
                                : s.type === "dropoff"
                                  ? "all remaining"
                                  : ""
                            )} at ${sanitize(s.address)}${
                              s.greyTarmac ? " <strong style=\"color:#e0c341;\">[Grey Tarmac]</strong>" : ""
                            }`
                        )
                        .join("<br/>")}</td></tr>
                      ${
                        car.notes?.trim()
                          ? `<tr><td style="padding: 0 0 10px; color: #8a8070;">Notes: ${sanitize(
                              car.notes.trim()
                            )}</td></tr>`
                          : ""
                      }`;
                    })
                    .join("")}
                </table>
                <p style="font-size: 11px; color: #8a8070; margin-top: 24px;">
                  Need to change or cancel? Open the travel desk, or reply to this email.
                  All journeys are handled with complete discretion.
                </p>
              </div>
            `,
          }),
        });
      } catch (bookerMailErr) {
        console.error("Booker confirmation email failed (non-blocking):", bookerMailErr);
      }
    }

    if (confirmedReferences.length === 0) {
      // An amendment the booking system will not take is still a clear
      // instruction from the desk, so pass it to the ops team by hand. The ops
      // email above already carries the new details, marked AMENDED.
      if (amendReference) {
        // Record the requested details so the desk sees what it asked for,
        // marked as awaiting the office rather than confirmed
        await supabase
          .from("bookings")
          .update({ ...carRowValues[0], status: "Amendment requested" })
          .eq("reference", amendReference);
        return json(200, {
          success: true,
          handedToOps: true,
          references: [amendReference],
          failed: [],
          message:
            "Your travel team has been asked to make this change and will confirm shortly.",
        });
      }
      return json(502, {
        success: false,
        error: "We couldn't send this request to the booking system. Our team has been notified; please contact us directly.",
      });
    }

    return json(200, {
      success: true,
      references: confirmedReferences,
      failed: failedReferences,
      officeTold,
      ...(officeTold
        ? {}
        : {
            warning:
              "We could not email the office about this booking. Please call them to confirm it.",
          }),
    });
  } catch (error: unknown) {
    console.error("Error processing corporate booking:", error);
    return json(500, { success: false, error: "An error occurred processing your request." });
  }
});
