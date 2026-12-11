import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const MAX_REQUESTS_PER_HOUR = 10;
const DEFAULT_COLLECTION_TIME = { hours: "09", minutes: "00" };

// Map vehicle names to Dispatch booking classes
import {
  MIN_NOTICE_MINUTES,
  availabilityReason,
} from "../_shared/availability.ts";
import { ukWallClockUtc } from "../_shared/ukTime.ts";
import {
  parseNotes,
  parseChildren,
  parseBusiness,
  parseClientCar,
  describeChildren,
  describeClientCar,
  detailLines,
} from "../_shared/bookingDetails.ts";
import { transferAuth, bookingTransferUrl } from "../_shared/dispatch.ts";

const CLIENT_CAR_VEHICLE = "Client's own car";



const vehicleToBookingClass: Record<string, string> = {
  "Range Rover": "Executive",
  "S-Class": "Executive",
  "Viano": "VIP",
  "JetClass": "VIP",
  "JetClass Senzati": "VIP",
};

const dispatchMonthNames = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const dispatchMonthLookup = dispatchMonthNames.reduce<Record<string, number>>((acc, month, index) => {
  acc[month.toLowerCase()] = index;
  return acc;
}, {});

const padNumber = (value: number | string) => value.toString().padStart(2, "0");
/**
 * When the car is wanted, taken from the time the member typed and read as a
 * clock here rather than wherever they are.
 *
 * The app works the instant out from the phone's own timezone, which is right
 * for a member in Manchester and an hour or more wrong for one in Dubai, who
 * still means a UK pickup time. The typed wall clock is the honest source.
 */
const pickupInstant = (raw: unknown, fallback: unknown): Date | null => {
  if (typeof raw === "string") {
    const m = raw.trim().match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})\s+(\d{1,2}):(\d{2})/);
    const month = m ? dispatchMonthLookup[m[2].toLowerCase()] : undefined;
    if (m && month !== undefined) {
      const ymd = `${m[3]}-${String(month + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
      const when = ukWallClockUtc(ymd, `${m[4].padStart(2, "0")}:${m[5]}`);
      if (!Number.isNaN(when.getTime())) return when;
    }
  }
  if (typeof fallback === "string" && !Number.isNaN(Date.parse(fallback))) {
    return new Date(fallback);
  }
  return null;
};


const formatDispatchDate = (day: number, monthIndex: number, year: number) =>
  `${padNumber(day)}-${dispatchMonthNames[monthIndex]}-${year}`;

const buildCollectionDateTime = (travelDateRaw?: string, travelDateDisplay?: string) => {
  const candidates = [travelDateRaw, travelDateDisplay]
    .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
    .map((value) => value.trim().replace(/,/g, "").replace(/\b(\d{1,2})(st|nd|rd|th)\b/gi, "$1"));

  for (const candidate of candidates) {
    const dispatchFormatMatch = candidate.match(/^(\d{2})-([A-Za-z]{3})-(\d{4})(?:\s+(\d{2}):(\d{2}))?$/);
    if (dispatchFormatMatch) {
      const [, day, monthToken, year, hours = DEFAULT_COLLECTION_TIME.hours, minutes = DEFAULT_COLLECTION_TIME.minutes] = dispatchFormatMatch;
      const monthIndex = dispatchMonthLookup[monthToken.toLowerCase()];

      if (monthIndex !== undefined) {
        return `${formatDispatchDate(Number(day), monthIndex, Number(year))} ${hours}:${minutes}`;
      }
    }

    const isoFormatMatch = candidate.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}):(\d{2})(?::\d{2})?)?/);
    if (isoFormatMatch) {
      const [, year, month, day, hours = DEFAULT_COLLECTION_TIME.hours, minutes = DEFAULT_COLLECTION_TIME.minutes] = isoFormatMatch;
      return `${formatDispatchDate(Number(day), Number(month) - 1, Number(year))} ${hours}:${minutes}`;
    }

    const parsed = new Date(candidate);
    if (!Number.isNaN(parsed.getTime())) {
      return `${formatDispatchDate(parsed.getDate(), parsed.getMonth(), parsed.getFullYear())} ${DEFAULT_COLLECTION_TIME.hours}:${DEFAULT_COLLECTION_TIME.minutes}`;
    }
  }

  throw new Error("Invalid travel date supplied for Dispatch booking");
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
    if (!RESEND_API_KEY) {
      throw new Error("RESEND_API_KEY is not configured");
    }

    const DISPATCH_TRANSFER_REFERENCE = Deno.env.get("DISPATCH_TRANSFER_REFERENCE");
    // Preferred over the reference for the password; see _shared/dispatch.ts
    const DISPATCH_TRANSFER_API_KEY = Deno.env.get("DISPATCH_TRANSFER_API_KEY") ?? "";
    if (!DISPATCH_TRANSFER_REFERENCE) {
      throw new Error("DISPATCH_TRANSFER_REFERENCE is not configured");
    }

    // Database client
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, supabaseKey);

    // Members only: require an authenticated user with an active profile
    const authHeader = req.headers.get("Authorization") ?? "";
    const token = authHeader.replace("Bearer ", "");
    const { data: userData, error: userError } = await supabase.auth.getUser(token);
    if (userError || !userData?.user) {
      return new Response(JSON.stringify({ success: false, error: "Sign in required" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    // Require the SMS second factor: this session must appear in mfa_sessions
    // (the session_id claim is trustworthy because getUser() validated the token)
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
      ? await supabase
          .from("mfa_sessions")
          .select("id")
          .eq("session_id", sessionId)
          .maybeSingle()
      : { data: null };
    if (!verifiedSession) {
      return new Response(
        JSON.stringify({ success: false, error: "Two-factor verification required" }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const { data: memberProfile } = await supabase
      .from("profiles")
      .select("status, primary_member_id")
      .eq("id", userData.user.id)
      .maybeSingle();
    if (!memberProfile || memberProfile.status !== "active") {
      return new Response(JSON.stringify({ success: false, error: "Membership not active" }), {
        status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // A family member books on someone else's account. Without saying whose,
    // the office sees only the passenger and has nothing to bill against.
    let accountHolder: { full_name: string; phone: string } | null = null;
    if (memberProfile.primary_member_id) {
      const { data: holder } = await supabase
        .from("profiles")
        .select("full_name, phone")
        .eq("id", memberProfile.primary_member_id)
        .maybeSingle();
      if (holder) {
        accountHolder = {
          full_name: (holder.full_name as string) ?? "",
          phone: (holder.phone as string) ?? "",
        };
      }
    }

    const body = await req.json();

    // Honeypot check
    if (body.website) {
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { name, email, phone, travelDate, travelDateRaw, vehicle, passengers, bags, pickupAddress, dropoffAddress } = body;

    // Journey type: to a destination (default) or by-the-hour at the
    // passenger's direction
    const journeyType =
      body.journeyType === "hourly"
        ? "hourly"
        : body.journeyType === "client_car"
          ? "client_car"
          : "destination";
    const asDirectedHours =
      journeyType === "hourly" ? parseInt(String(body.asDirectedHours), 10) : null;

    // The extra detail: notes, children, who is paying, the client's own car
    const notes = parseNotes(body.notes);
    const children = parseChildren(body.children);
    const bookingType = body.bookingType === "business" ? "business" : "personal";
    const business = bookingType === "business" ? parseBusiness(body.business) : null;
    if (bookingType === "business" && !business) {
      return new Response(JSON.stringify({ success: false, error: "Please give the company name for a business booking" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const clientCar = journeyType === "client_car" ? parseClientCar(body.clientCar) : null;

    // Amending? Reuse the original reference so Dispatch overwrites the booking.
    // Declared here because the notice rule below needs it: an amendment is
    // allowed to keep a pickup time that has already come close.
    const amendReference =
      typeof body.amendReference === "string" && body.amendReference ? body.amendReference : null;

    // The same notice rule the form applies, enforced here too: an older app
    // or a direct call must not slip a car in for ten minutes' time
    const collectionAtRaw = pickupInstant(body.travelDateRaw, body.collectionAt);
    if (!amendReference && collectionAtRaw) {
      const noticeMinutes = (collectionAtRaw.getTime() - Date.now()) / 60000;
      if (noticeMinutes < MIN_NOTICE_MINUTES) {
        return new Response(
          JSON.stringify({
            success: false,
            error: `Please choose a pickup time at least ${MIN_NOTICE_MINUTES} minutes from now, or call us for a car sooner.`,
          }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    }

    // Taken, but not promised: inside two hours, or an overnight pickup
    const availability = collectionAtRaw ? availabilityReason(collectionAtRaw) : null;

    // A return journey is a second car later the same trip, not a longer hire:
    // it becomes its own booking so it has its own chauffeur and its own
    // confirmation. Never on an hourly hire (the car is already waiting).
    const wantsReturn =
      body.returnJourney === true && journeyType !== "hourly" && !body.amendReference;
    const returnLeg = wantsReturn
      ? pickupInstant(body.returnTravelDateRaw, body.returnCollectionAt)
      : null;
    const returnCollectionAt =
      returnLeg
        ? returnLeg.toISOString()
        : null;
    if (wantsReturn && !returnCollectionAt) {
      return new Response(JSON.stringify({ success: false, error: "Please give the date and time of the return journey" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (journeyType === "client_car" && !clientCar) {
      return new Response(JSON.stringify({ success: false, error: "Please give the car's make, model and registration" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (journeyType === "hourly" && (!Number.isFinite(asDirectedHours) || asDirectedHours! < 3 || asDirectedHours! > 24)) {
      return new Response(JSON.stringify({ success: false, error: "Invalid hire duration (minimum 3 hours)" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const isValidStop = (s: unknown): s is Record<string, string> =>
      !!s && typeof s === "object" &&
      !!(s as Record<string, unknown>).line1 &&
      !!(s as Record<string, unknown>).town &&
      !!(s as Record<string, unknown>).postcode;
    const viaStops: Record<string, string>[] =
      journeyType !== "hourly" && Array.isArray(body.viaStops)
        ? body.viaStops.slice(0, 5).filter(isValidStop)
        : [];

    // Basic server-side validation
    if (!name || typeof name !== "string" || name.trim().length === 0 || name.length > 100) {
      return new Response(JSON.stringify({ success: false, error: "Invalid name" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (!email || typeof email !== "string" || !email.includes("@") || email.length > 255) {
      return new Response(JSON.stringify({ success: false, error: "Invalid email" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (!phone || typeof phone !== "string" || phone.trim().length === 0 || phone.length > 30) {
      return new Response(JSON.stringify({ success: false, error: "Invalid phone" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (!travelDate || typeof travelDate !== "string" || travelDate.length > 50) {
      return new Response(JSON.stringify({ success: false, error: "Invalid travel date" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const allowedVehicles = ["Range Rover", "S-Class", "Viano", "JetClass", "JetClass Senzati"];
    if (journeyType !== "client_car" && (!vehicle || !allowedVehicles.includes(vehicle))) {
      return new Response(JSON.stringify({ success: false, error: "Invalid vehicle" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (!pickupAddress || !pickupAddress.line1 || !pickupAddress.town || !pickupAddress.postcode) {
      return new Response(JSON.stringify({ success: false, error: "Invalid pickup address" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (
      journeyType !== "hourly" &&
      (!dropoffAddress || !dropoffAddress.line1 || !dropoffAddress.town || !dropoffAddress.postcode)
    ) {
      return new Response(JSON.stringify({ success: false, error: "Invalid dropoff address" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Sanitize inputs for HTML email
    const sanitize = (str: string) =>
      str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

    const safeName = sanitize(name.trim());
    const safeEmail = sanitize(email.trim());
    const safePhone = sanitize(phone.trim());
    const safeTravelDate = sanitize(travelDate.trim());
    const vehicleName = journeyType === "client_car" ? CLIENT_CAR_VEHICLE : vehicle;
    const safeVehicle = sanitize(vehicleName);

    // Rate limiting
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
               req.headers.get("cf-connecting-ip") || "unknown";

    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const { count } = await supabase
      .from("rate_limits")
      .select("*", { count: "exact", head: true })
      .eq("ip_address", ip)
      .eq("endpoint", "send-booking")
      .gte("created_at", oneHourAgo);

    if ((count ?? 0) >= MAX_REQUESTS_PER_HOUR) {
      return new Response(
        JSON.stringify({ success: false, error: "Too many requests. Please try again later." }),
        { status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Record this request for rate limiting
    await supabase.from("rate_limits").insert({ ip_address: ip, endpoint: "send-booking" });

    let storedAssignedBookingId: string | number | null = null;
    if (amendReference) {
      const { data: existing } = await supabase
        .from("bookings")
        .select("reference, user_id, assigned_booking_id")
        .eq("reference", amendReference)
        .maybeSingle();
      storedAssignedBookingId = existing?.assigned_booking_id ?? null;
      if (!existing || existing.user_id !== userData.user.id) {
        return new Response(JSON.stringify({ success: false, error: "Booking not found" }), {
          status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    // Store the booking against the member so it appears in My Bookings
    const bookingReference = amendReference ?? `APEXIA-${Date.now()}`;
    const collectionAt = collectionAtRaw ? collectionAtRaw.toISOString() : null;
    const bookingRow = {
      name: name.trim(),
      email: email.trim(),
      phone: phone.trim(),
      travel_date: travelDate,
      vehicle: vehicleName,
      passengers: passengers ?? 1,
      bags: bags ?? 0,
      collection_at: collectionAt,
      pickup: pickupAddress,
      dropoff: journeyType !== "hourly" ? dropoffAddress : null,
      journey_type: journeyType,
      as_directed_hours: asDirectedHours,
      via: viaStops.length > 0 ? viaStops : null,
      notes,
      subject_to_availability: availability !== null,
      children: children.length > 0 ? children : null,
      booking_type: bookingType,
      business,
      client_car: clientCar,
    };
    // Remember business details so the next booking starts filled in
    if (business) {
      await supabase
        .from("profiles")
        .update({ business_defaults: business })
        .eq("id", userData.user.id);
    }
    // The return leg: the same journey the other way round, at the later time
    const returnReference = wantsReturn ? `${bookingReference}-R` : null;
    const returnTravelDate =
      typeof body.returnTravelDate === "string" ? body.returnTravelDate.trim().slice(0, 50) : "";
    const returnRow = wantsReturn
      ? {
          ...bookingRow,
          travel_date: returnTravelDate || bookingRow.travel_date,
          collection_at: returnCollectionAt,
          pickup: dropoffAddress,
          dropoff: pickupAddress,
          // Coming back the way we went: the stops run in reverse
          via: viaStops.length > 0 ? [...viaStops].reverse() : null,
          return_of: bookingReference,
        }
      : null;

    if (!amendReference) {
      const { error: dbError } = await supabase.from("bookings").insert([
        {
          ...bookingRow,
          user_id: userData.user.id,
          reference: bookingReference,
          status: "Requested",
        },
        ...(returnRow
          ? [{ ...returnRow, user_id: userData.user.id, reference: returnReference, status: "Requested" }]
          : []),
      ]);
      if (dbError) {
        console.error("DB insert error:", dbError);
      }
    }

    // --- Send to Dispatch Transfer API ---
    const collectionDateTime = buildCollectionDateTime(travelDateRaw, travelDate);
    const bookingClass =
      journeyType === "client_car" ? "Executive" : vehicleToBookingClass[vehicle] || "Executive";
    const dispatchNotes = [
      journeyType === "client_car"
        ? "VEHICLE: CLIENT'S OWN CAR (CHAUFFEUR ONLY)"
        : journeyType === "hourly"
          ? `VEHICLE: ${vehicle.toUpperCase()}. As directed hire: ${asDirectedHours} hours.`
          : `VEHICLE: ${vehicle.toUpperCase()}`,
      ...(accountHolder ? [`ACCOUNT: ${accountHolder.full_name}`] : []),
      ...detailLines({ children, clientCar, business, notes }),
    ].join(" | ");

    const dispatchPayload = {
      Reference: bookingReference,
      CollectionDateTime: collectionDateTime,
      NumPassengers: passengers ?? 1,
      PassengerName: name.trim(),
      PassengerPhoneNumber: phone.trim(),
      PassengerMobileNumber: phone.trim(),
      PassengerEmailAddress: email.trim(),
      BookingClass: bookingClass,
      NumSuitcases: bags ?? 0,
      BookedBy: "Website",
      // Booking class only distinguishes Executive from VIP, so the model
      // leads the notes: it is the one place the dispatcher sees which car
      BookingNotes: dispatchNotes,
      AsDirected: journeyType === "hourly" ? "T" : "F",
      ...(journeyType === "hourly"
        ? { AsDirectedTime: asDirectedHours! * 60, AsDirectedMileage: 0 }
        : {}),
      PickUpAddress: {
        Line1: pickupAddress.line1?.trim() || "",
        Line2: pickupAddress.line2?.trim() || "",
        Town: pickupAddress.town?.trim() || "",
        Postcode: pickupAddress.postcode?.trim() || "",
        Country: pickupAddress.country?.trim() || "United Kingdom",
      },
      ...(journeyType !== "hourly"
        ? {
            DropOffAddress: {
              Line1: dropoffAddress.line1?.trim() || "",
              Line2: dropoffAddress.line2?.trim() || "",
              Town: dropoffAddress.town?.trim() || "",
              Postcode: dropoffAddress.postcode?.trim() || "",
              Country: dropoffAddress.country?.trim() || "United Kingdom",
            },
          }
        : {}),
      // Stops en route map to Dispatch via addresses
      ...Object.fromEntries(
        viaStops.map((stop, i) => [
          `ViaAddress${i + 1}`,
          {
            Line1: stop.line1?.trim() || "",
            Line2: stop.line2?.trim() || "",
            Town: stop.town?.trim() || "",
            Postcode: stop.postcode?.trim() || "",
            Country: stop.country?.trim() || "United Kingdom",
          },
        ])
      ),
    };

    // Same journey, reversed: swap the ends and run the stops the other way.
    // Dispatch takes several bookings in one transfer, so both legs go together.
    const returnPayload = wantsReturn
      ? {
          ...dispatchPayload,
          Reference: returnReference!,
          CollectionDateTime: buildCollectionDateTime(
            typeof body.returnTravelDateRaw === "string" ? body.returnTravelDateRaw : "",
            returnTravelDate
          ),
          BookingNotes: `RETURN LEG of ${bookingReference}. ${dispatchNotes}`,
          PickUpAddress: dispatchPayload.DropOffAddress,
          DropOffAddress: dispatchPayload.PickUpAddress,
          ...Object.fromEntries(
            [...viaStops].reverse().map((stop, i) => [
              `ViaAddress${i + 1}`,
              {
                Line1: stop.line1?.trim() || "",
                Line2: stop.line2?.trim() || "",
                Town: stop.town?.trim() || "",
                Postcode: stop.postcode?.trim() || "",
                Country: stop.country?.trim() || "United Kingdom",
              },
            ])
          ),
        }
      : null;

    const legs: { reference: string; payload: Record<string, unknown> }[] = [
      { reference: bookingReference, payload: dispatchPayload },
      ...(returnPayload ? [{ reference: returnReference!, payload: returnPayload }] : []),
    ];

    const dispatchAuth = transferAuth(DISPATCH_TRANSFER_API_KEY, DISPATCH_TRANSFER_REFERENCE);

    const dispatchUrl = bookingTransferUrl(DISPATCH_TRANSFER_REFERENCE);

    let dispatchFailureMessage: string | null = null;
    let amendDuplicateWarning: string | null = null;
    let returnFailureMessage: string | null = null;

    try {
      const dispatchRes = await fetch(dispatchUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Basic ${dispatchAuth}`,
        },
        body: JSON.stringify({ Bookings: legs.map((l) => l.payload) }),
      });

      const dispatchData = await dispatchRes.json();
      console.log("Dispatch API response:", JSON.stringify(dispatchData));

      const dispatchResult = Array.isArray(dispatchData?.Result) ? dispatchData.Result[0] : dispatchData;
      const resultBookings = Array.isArray(dispatchResult?.Bookings) ? dispatchResult.Bookings : [];
      const matchFor = (reference: string, index: number) =>
        resultBookings.find(
          (b: Record<string, unknown>) => b.BookingReference === reference || b.Reference === reference
        ) ?? resultBookings[index];
      const dispatchBooking = matchFor(bookingReference, 0);

      if (!dispatchRes.ok) {
        dispatchFailureMessage = `Dispatch API returned HTTP ${dispatchRes.status}`;
      } else if (dispatchResult?.TransferStatus === "Failed") {
        dispatchFailureMessage = dispatchResult?.Message || "Dispatch transfer failed";
      } else if (!dispatchBooking || dispatchBooking?.Status === "Failed") {
        dispatchFailureMessage = dispatchBooking?.Message || "Dispatch booking failed";
      }

      if (dispatchFailureMessage) {
        console.error("Dispatch transfer failed:", dispatchFailureMessage);
      } else if (amendReference) {
        // Dispatch answering "success" to an amendment does not prove it
        // amended anything. When the match fails it creates a second job
        // instead, which is how a ghost booking reached a match day without
        // anybody noticing until the office saw it on screen the next
        // morning. A different AssignedBookingID coming back is that
        // happening, so say so rather than overwrite our record in silence.
        //
        // Reported, not failed. We do not yet know whether Dispatch returns
        // the original id on a matched amendment or a fresh one every time,
        // so treating a mismatch as a refusal could dead-end every change.
        const returnedBookingId = dispatchBooking?.AssignedBookingID ?? null;
        if (
          returnedBookingId &&
          storedAssignedBookingId &&
          String(returnedBookingId) !== String(storedAssignedBookingId)
        ) {
          amendDuplicateWarning =
            `We hold Dispatch booking ${storedAssignedBookingId} against this reference, ` +
            `and the amendment came back as ${returnedBookingId}.`;
          dispatchFailureMessage =
            "Dispatch created a second booking instead of amending the first";
          console.error(
            "Amendment duplicated:",
            amendReference,
            storedAssignedBookingId,
            returnedBookingId
          );
        } else {
          // Amendment accepted: write the new details over our record
          await supabase
            .from("bookings")
            .update({ ...bookingRow, status: "Confirmed" })
            .eq("reference", bookingReference);
        }
      } else {
        // Link our record to the booking created in Dispatch
        await supabase
          .from("bookings")
          .update({
            assigned_booking_id: dispatchBooking?.AssignedBookingID ?? null,
            assigned_reference: dispatchBooking?.AssignedBookingReference ?? null,
            status: "Confirmed",
          })
          .eq("reference", bookingReference);
      }

      // The return leg stands or falls on its own: an outbound car is still
      // worth having if the return needs the office to key it by hand
      if (returnReference && !dispatchFailureMessage) {
        const returnMatch = matchFor(returnReference, 1);
        if (!returnMatch || returnMatch.Status === "Failed") {
          returnFailureMessage = returnMatch?.Message || "Dispatch booking failed";
          console.error("Return leg failed:", returnFailureMessage);
        } else {
          await supabase
            .from("bookings")
            .update({
              assigned_booking_id: returnMatch?.AssignedBookingID ?? null,
              assigned_reference: returnMatch?.AssignedBookingReference ?? null,
              status: "Confirmed",
            })
            .eq("reference", returnReference);
        }
      }
    } catch (dispatchErr) {
      console.error("Dispatch API call failed:", dispatchErr);
      dispatchFailureMessage = "Dispatch API call failed";
    }

    // A failed amendment leaves the original booking standing, so only new
    // bookings are marked Failed
    if (dispatchFailureMessage && !amendReference) {
      // The office has the booking by email, so it is waiting on them rather
      // than lost. "Failed" would show the member a dead end in red.
      const handed = [bookingReference, ...(returnReference ? [returnReference] : [])];
      await supabase
        .from("bookings")
        .update({ status: "Awaiting office" })
        .in("reference", handed);
    } else if (returnFailureMessage && returnReference) {
      // Our record keeps the details; the ops email carries them too
      await supabase
        .from("bookings")
        .update({ status: "Amendment requested" })
        .eq("reference", returnReference);
    }

    // --- Send email notification ---
    const safePickup = `${sanitize(pickupAddress.line1 || "")}, ${sanitize(pickupAddress.town || "")}, ${sanitize(pickupAddress.postcode || "")}`;
    const safeDropoff =
      journeyType === "hourly"
        ? `As directed (${asDirectedHours} hour hire)`
        : `${sanitize(dropoffAddress.line1 || "")}, ${sanitize(dropoffAddress.town || "")}, ${sanitize(dropoffAddress.postcode || "")}`;
    const rowStyle = `padding: 12px 0; color: #8a8070; font-size: 12px; text-transform: uppercase; letter-spacing: 0.15em; vertical-align: top;`;
    const detailRows = [
      clientCar
        ? `<tr><td style="${rowStyle}">Client's car</td><td style="padding: 12px 0; color: #e0c341;">${sanitize(describeClientCar(clientCar))}</td></tr>`
        : "",
      children.length > 0
        ? `<tr><td style="${rowStyle}">Children</td><td style="padding: 12px 0; color: #e0c341;">${sanitize(describeChildren(children))}</td></tr>`
        : "",
      business
        ? `<tr><td style="${rowStyle}">Business</td><td style="padding: 12px 0;">${sanitize(business.company)}${
            business.department ? `, ${sanitize(business.department)}` : ""
          }${business.clients ? `<br/>Clients: ${sanitize(business.clients)}` : ""}${
            business.pa_name || business.pa_contact
              ? `<br/>PA: ${sanitize([business.pa_name, business.pa_contact].filter(Boolean).join(", "))}`
              : ""
          }${business.invoice_address ? `<br/>Invoice to: ${sanitize(business.invoice_address)}` : ""}</td></tr>`
        : "",
      notes
        ? `<tr><td style="${rowStyle}">Notes</td><td style="padding: 12px 0; white-space: pre-wrap;">${sanitize(notes)}</td></tr>`
        : "",
      wantsReturn
        ? `<tr><td style="${rowStyle}">Return</td><td style="padding: 12px 0; color: #e0c341;">${sanitize(
            returnTravelDate
          )} &nbsp;|&nbsp; ${safeDropoff} &rarr; ${safePickup}${
            returnFailureMessage
              ? '<br/><strong style="color: #d06060;">The return leg did not transfer. Please enter it by hand.</strong>'
              : ""
          }</td></tr>`
        : "",
    ].join("");
    const stopsRows = viaStops
      .map(
        (stop, i) =>
          `<tr><td style="padding: 12px 0; color: #8a8070; font-size: 12px; text-transform: uppercase; letter-spacing: 0.15em;">Stop ${i + 1}</td><td style="padding: 12px 0;">${sanitize(stop.line1 || "")}, ${sanitize(stop.town || "")}, ${sanitize(stop.postcode || "")}</td></tr>`
      )
      .join("");

    const htmlBody = `
      <div style="font-family: 'Helvetica Neue', sans-serif; max-width: 600px; margin: 0 auto; background: #0a0a0a; color: #e0d5c4; padding: 40px;">
        <h1 style="font-size: 24px; font-weight: 300; letter-spacing: 0.1em; border-bottom: 1px solid #2a2a2a; padding-bottom: 20px; color: #b89b5e;">
          ${amendReference ? "Booking Amended" : "New Booking Enquiry"}
        </h1>
        <table style="width: 100%; margin-top: 24px; border-collapse: collapse;">
          <tr><td style="padding: 12px 0; color: #8a8070; font-size: 12px; text-transform: uppercase; letter-spacing: 0.15em;">Name</td><td style="padding: 12px 0;">${safeName}</td></tr>
          ${
            accountHolder
              ? `<tr><td style="padding: 12px 0; color: #8a8070; font-size: 12px; text-transform: uppercase; letter-spacing: 0.15em;">Account</td><td style="padding: 12px 0; color: #e0c341;">${sanitize(
                  accountHolder.full_name
                )}${accountHolder.phone ? ` &middot; ${sanitize(accountHolder.phone)}` : ""}</td></tr>`
              : ""
          }
          <tr><td style="padding: 12px 0; color: #8a8070; font-size: 12px; text-transform: uppercase; letter-spacing: 0.15em;">Email</td><td style="padding: 12px 0;">${safeEmail}</td></tr>
          <tr><td style="padding: 12px 0; color: #8a8070; font-size: 12px; text-transform: uppercase; letter-spacing: 0.15em;">Phone</td><td style="padding: 12px 0;">${safePhone}</td></tr>
          <tr><td style="padding: 12px 0; color: #8a8070; font-size: 12px; text-transform: uppercase; letter-spacing: 0.15em;">Travel Date</td><td style="padding: 12px 0;">${safeTravelDate}</td></tr>
          <tr><td style="padding: 12px 0; color: #8a8070; font-size: 12px; text-transform: uppercase; letter-spacing: 0.15em;">Vehicle</td><td style="padding: 12px 0;">${safeVehicle}</td></tr>
          <tr><td style="padding: 12px 0; color: #8a8070; font-size: 12px; text-transform: uppercase; letter-spacing: 0.15em;">Passengers</td><td style="padding: 12px 0;">${passengers ?? 'N/A'}</td></tr>
          <tr><td style="padding: 12px 0; color: #8a8070; font-size: 12px; text-transform: uppercase; letter-spacing: 0.15em;">Luggage</td><td style="padding: 12px 0;">${bags ?? 0}</td></tr>
          <tr><td style="padding: 12px 0; color: #8a8070; font-size: 12px; text-transform: uppercase; letter-spacing: 0.15em;">Pickup</td><td style="padding: 12px 0;">${safePickup}</td></tr>
          ${stopsRows}
          <tr><td style="padding: 12px 0; color: #8a8070; font-size: 12px; text-transform: uppercase; letter-spacing: 0.15em;">Dropoff</td><td style="padding: 12px 0;">${safeDropoff}</td></tr>
          ${detailRows}
        </table>
        ${
          dispatchFailureMessage && !amendDuplicateWarning
            ? `<p style="margin-top: 24px; padding: 14px 16px; background: #3A1A1A; border-left: 3px solid #e05a5a; color: #ffb4b4; font-size: 13px;">
                 <strong>${
                   amendReference
                     ? "THIS CHANGE IS NOT IN DISPATCH"
                     : "THIS BOOKING IS NOT IN DISPATCH"
                 }</strong>, please ${amendReference ? "apply it" : "enter it"} by hand.<br/>
                 Reason given: ${sanitize(dispatchFailureMessage)}<br/>
                 The member has been told we have their ${
                   amendReference ? "change" : "booking"
                 } and will confirm it shortly.
               </p>`
            : ""
        }
        ${
          amendDuplicateWarning
            ? `<p style="margin-top: 24px; padding: 14px 16px; background: #3A1A1A; border-left: 3px solid #e05a5a; color: #ffb4b4; font-size: 13px;">
                 <strong>DISPATCH NOW HOLDS TWO JOBS FOR THIS REFERENCE</strong>, please remove the original by hand.<br/>
                 ${sanitize(amendDuplicateWarning)}<br/>
                 The new details are on the new job. The original is still there at its old time.
               </p>`
            : ""
        }
        ${
          availability
            ? `<p style="margin-top: 24px; padding: 14px 16px; background: #2E2515; border-left: 3px solid #e0c341; color: #e0c341; font-size: 13px;">
                 <strong>SUBJECT TO AVAILABILITY</strong> &mdash; ${
                   availability === "short-notice"
                     ? "booked inside two hours."
                     : "pickup is between midnight and 6am."
                 }<br/>The member has been told this is not yet confirmed. Please cover it or cancel it in Dispatch, which tells them straight away.
               </p>`
            : ""
        }
      </div>
    `;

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
          amendReference
            ? amendDuplicateWarning
              ? "ACTION NEEDED - Booking AMENDED (DUPLICATE IN DISPATCH)"
              : dispatchFailureMessage
                ? "ACTION NEEDED - Booking AMENDED (APPLY BY HAND)"
                : "Booking AMENDED"
            : dispatchFailureMessage
              ? "ACTION NEEDED - NOT IN DISPATCH (ENTER BY HAND)"
              : "Booking Enquiry"
        }: ${safeName}${accountHolder ? ` for ${sanitize(accountHolder.full_name)}` : ""} (${safeVehicle})${clientCar ? " - CLIENT'S OWN CAR" : ""}${
          children.length > 0 ? " - CHILD SEATS" : ""
        }${wantsReturn ? (returnFailureMessage ? " - RETURN NEEDS ENTERING" : " - PLUS RETURN") : ""}${
          availability ? " - SUBJECT TO AVAILABILITY" : ""
        }`,
        html: htmlBody,
        reply_to: email.trim(),
      }),
    });

    const data = await res.json();

    // By now the booking is in our records and, unless Dispatch refused it, in
    // Dispatch too. A failed email must not tell the member their car failed,
    // or they will book the same journey a second time.
    const emailFailed = !res.ok;
    if (emailFailed) {
      console.error(`Resend API error [${res.status}]: ${JSON.stringify(data)}`);
    }

    // Only when both the transfer and the email failed is the booking really
    // with nobody, and that is the one case worth asking them to call about.
    if (emailFailed && dispatchFailureMessage) {
      return new Response(
        JSON.stringify({
          success: false,
          error: "We have your booking on file but could not reach our office. Please call us to confirm it.",
        }),
        { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (dispatchFailureMessage && amendReference) {
      // The change cannot be applied automatically, but the ops email above
      // carries the new details, so hand it over rather than dead-ending.
      // Our record shows the requested details, awaiting the office.
      await supabase
        .from("bookings")
        .update({ ...bookingRow, status: "Amendment requested" })
        .eq("reference", bookingReference);
      return new Response(
        JSON.stringify({
          success: true,
          handedToOps: true,
          message:
            "Your changes have been sent to our team, who will confirm them shortly.",
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (dispatchFailureMessage) {
      // The booking system refused the transfer, but the ops email above
      // carries every detail, so the office can enter it by hand. The member
      // is told we have it rather than being sent away to try again.
      return new Response(
        JSON.stringify({
          success: true,
          handedToOps: true,
          message:
            "Your booking has been sent to our team, who will confirm it shortly.",
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    return new Response(
      JSON.stringify({
        success: true,
        ...(returnFailureMessage
          ? {
              returnHandedToOps: true,
              message:
                "Your outward journey is booked. Your return has been sent to our team, who will confirm it shortly.",
            }
          : wantsReturn
            ? { returnBooked: true }
            : {}),
      }),
      {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  } catch (error: unknown) {
    console.error("Error sending booking email:", error);
    return new Response(
      JSON.stringify({ success: false, error: "An error occurred processing your request." }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  }
});
