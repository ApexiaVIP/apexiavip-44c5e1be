import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { followLink } from "../_shared/notify.ts";
import { recordHeartbeat } from "../_shared/heartbeat.ts";
import { transferAuth, statusTransferUrl } from "../_shared/dispatch.ts";
import { claimForChauffeurs } from "../_shared/claimChauffeur.ts";
import { classify, shouldAnnounce } from "../_shared/journeyStage.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

/** How far either side of a collection time a booking is worth watching. */
const WATCH_BEFORE_HOURS = 24 * 14;
const WATCH_AFTER_HOURS = 4;
const MAX_WATCHED = 100;
// Dispatch refuses a status check within thirty seconds of the last one for
// the same booking, and refuses the whole request when one booking in it is
// too soon. So one member watching their car could lose the answer for every
// other booking in the sweep. Keep DISPATCH_RECHECK_MS in src/lib/bookingLive.ts
// in step with this.
const DISPATCH_RECHECK_MS = 30_000;
// A little past Dispatch's own window, so a clock a second out cannot bite
const RECHECK_MARGIN_MS = 5_000;

const trySendSms = async (to: string, message: string) => {
  const sid = Deno.env.get("TWILIO_ACCOUNT_SID");
  const authToken = Deno.env.get("TWILIO_AUTH_TOKEN");
  const from = Deno.env.get("TWILIO_FROM");
  if (!sid || !authToken || !from || !to) return false;
  try {
    const params = new URLSearchParams({ To: to, Body: message });
    params.append(from.startsWith("MG") ? "MessagingServiceSid" : "From", from);
    const res = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Authorization: `Basic ${btoa(`${sid}:${authToken}`)}`,
        },
        body: params.toString(),
      }
    );
    if (!res.ok) {
      console.error("Status SMS failed:", res.status, await res.text());
      return false;
    }
    return true;
  } catch (err) {
    console.error("Status SMS failed:", err);
    return false;
  }
};

const ukWhen = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString("en-GB", {
        timeZone: "Europe/London",
        weekday: "short",
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "your journey";

/**
 * Two hours out, then one.
 *
 * Each has a window with both ends shut. Bounded only at the far end, the
 * two hour nudge would catch a job ten minutes away and tell a chauffeur he
 * had two hours, then the one hour nudge would text him again on top. Being
 * told you have two hours when you have ten minutes is not a reminder, it is
 * a reason to miss a VVIP.
 *
 * The lower end of the one hour window reaches back past the collection, so
 * a job booked inside the hour, or one the sweep stepped over, still gets a
 * single call on rather than none.
 */
const CALL_ON_STAGES = [
  { column: "called_on_2h_at", fromMinutes: 60, toMinutes: 120, stoppedByAck: true },
  { column: "called_on_1h_at", fromMinutes: -20, toMinutes: 60, stoppedByAck: false },
] as const;

/**
 * The client as it is actually built, not as the library defaults it.
 * ReturnType<typeof createClient> instantiates the default generics, which
 * type every table as never, so nothing read through it could be used.
 */
const adminClient = (url: string, key: string) =>
  createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
type Admin = ReturnType<typeof adminClient>;

/**
 * Wake the chauffeurs before their jobs, and let them answer.
 *
 * The booking team message every chauffeur on WhatsApp before every job to
 * find out whether they are up and moving, then chase the ones who do not
 * answer. That is a person doing by hand, every day, what a clock does.
 *
 * It needs nothing from Dispatch, so it runs whatever Dispatch is doing. A
 * chauffeur who has already answered is left alone: being chased by a
 * machine after you have said you are on your way is worse than being
 * chased by the office, who at least stop.
 */
const callChauffeursOn = async (
  admin: Admin,
  now: number
): Promise<{ due: number; sent: number; noMobile: number }> => {
  // Counted apart on purpose. A single number could not tell nothing being
  // due from a chauffeur we failed to reach, and every fault found this week
  // has been a silent zero.
  let due = 0;
  let sent = 0;
  let noMobile = 0;
  for (const stage of CALL_ON_STAGES) {
    /*
     * Saying you are up answers the two hour nudge, not the hour.
     *
     * Faz, 2 January: no text an hour before the job, where Dispatch always
     * sent one. Pressing "up and running" stamps an answer on every job in
     * the next twenty hours, and both nudges skipped anything answered, so
     * one press in the morning took the reminder off the whole day's work.
     * That was right while the only question being asked was whether he was
     * awake. The hour text is not that question: it is the job itself, the
     * time, the address and the passenger, which is the thing the office
     * used to send by hand and the thing a chauffeur plans the hour around.
     * Being awake at six does not tell you a half past seven in Wilmslow is
     * coming. So the two hour nudge still stops once answered, and the hour
     * one goes either way, still only once per job.
     */
    const base = admin
      .from("bookings")
      .select("reference, name, collection_at, pickup, driver_id, chauffeur_ack_at")
      .not("driver_id", "is", null)
      .not("collection_at", "is", null)
      .is(stage.column, null)
      .gte("collection_at", new Date(now + stage.fromMinutes * 60 * 1000).toISOString())
      .lte("collection_at", new Date(now + stage.toMinutes * 60 * 1000).toISOString())
      .not("status", "in", '("Cancelled","Failed","Completed")');
    const { data: jobs, error } = await (stage.stoppedByAck
      ? base.is("chauffeur_ack_at", null)
      : base)
      .order("collection_at")
      .limit(MAX_WATCHED);
    if (error) {
      // Before the migration lands these columns do not exist, and a sweep
      // that cannot call anybody on must still watch the bookings
      console.error("call on: could not read, skipping", error.message);
      return { due, sent, noMobile };
    }

    for (const job of jobs ?? []) {
      due += 1;
      const { data: who } = await admin
        .from("profiles")
        .select("phone")
        .eq("id", job.driver_id as string)
        .maybeSingle();
      const to = (who?.phone as string | null)?.trim();
      // The mark goes on whether or not there is a number to text, so a
      // chauffeur with no mobile on file is chased once in the log rather
      // than every five minutes for two hours
      await admin
        .from("bookings")
        .update({ [stage.column]: new Date().toISOString() })
        .eq("reference", job.reference as string);
      if (!to) {
        noMobile += 1;
        console.error("call on: no mobile for the chauffeur on", job.reference);
        continue;
      }

      const from = (job.pickup as { line1?: string; town?: string } | null) ?? {};
      const where = [from.line1, from.town].filter(Boolean).join(", ");
      // Led by the time itself rather than by how long is left. The time is
      // true whichever nudge this is and whenever it lands; "two hours" is
      // only true if nothing ever runs late.
      const message =
        `APEXIA VIP: you are on at ${ukWhen(job.collection_at as string | null)}` +
        `${where ? `, ${where}` : ""}` +
        `${job.name ? ` for ${job.name}` : ""}.` +
        // Asking again for an answer already given reads as not having been
        // heard, so one that has been answered is told, not asked.
        (job.chauffeur_ack_at ? " It is on your app." : " Open the app and tap to say you are on it.");
      if (await trySendSms(to, message)) sent += 1;
    }
  }
  return { due, sent, noMobile };
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const DISPATCH_TRANSFER_REFERENCE = Deno.env.get("DISPATCH_TRANSFER_REFERENCE");
    // Preferred over the reference for the password; see _shared/dispatch.ts
    const DISPATCH_TRANSFER_API_KEY = Deno.env.get("DISPATCH_TRANSFER_API_KEY") ?? "";
    if (!DISPATCH_TRANSFER_REFERENCE) {
      throw new Error("DISPATCH_TRANSFER_REFERENCE is not configured");
    }

    // Only the scheduled job may run this
    const token = (req.headers.get("Authorization") ?? "").replace("Bearer ", "").trim();
    if (token !== serviceKey) return json(401, { success: false, error: "Not permitted" });

    const admin = adminClient(supabaseUrl, serviceKey);

    const now = Date.now();

    // Calling the chauffeurs on needs nothing from Dispatch, so it runs
    // whatever Dispatch is doing
    const calledOn = await callChauffeursOn(admin, now);

    const { data: watched } = await admin
      .from("bookings")
      .select(
        "reference, user_id, corporate, name, phone, status, notified_status, collection_at, vehicle, subject_to_availability, driver_moment, status_checked_at"
      )
      .not("reference", "is", null)
      .not("collection_at", "is", null)
      .gte("collection_at", new Date(now - WATCH_AFTER_HOURS * 3600 * 1000).toISOString())
      .lte("collection_at", new Date(now + WATCH_BEFORE_HOURS * 3600 * 1000).toISOString())
      .not("status", "in", '("Cancelled","Failed","Completed")')
      .order("collection_at")
      .limit(MAX_WATCHED);

    // Somebody's app or the travel desk may have asked about one of these
    // seconds ago. Including it would have Dispatch refuse the whole request,
    // and the next sweep is only five minutes away.
    const askedTooRecently = now - (DISPATCH_RECHECK_MS + RECHECK_MARGIN_MS);
    const all = watched ?? [];
    const bookings = all.filter((b) => {
      const last = b.status_checked_at ? Date.parse(b.status_checked_at as string) : NaN;
      return Number.isNaN(last) || last < askedTooRecently;
    });
    const heldOver = all.length - bookings.length;
    if (bookings.length === 0) {
      // A sweep that found everybody checked a moment ago still ran
      await recordHeartbeat(admin, "booking-watch", { watched: 0, heldOver, calledOn });
      return json(200, { success: true, watched: 0, notified: 0, heldOver });
    }

    // Ask Dispatch where each of them stands
    const auth = transferAuth(DISPATCH_TRANSFER_API_KEY, DISPATCH_TRANSFER_REFERENCE);
    const res = await fetch(
      statusTransferUrl(DISPATCH_TRANSFER_REFERENCE),
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Basic ${auth}` },
        body: JSON.stringify({ Bookings: bookings.map((b) => ({ Reference: b.reference })) }),
      }
    );
    if (!res.ok) {
      const body = await res.text();
      console.error("Dispatch status HTTP", res.status, body);
      return json(502, {
        success: false,
        error:
          res.status === 429
            ? "The booking system asked us to wait before checking these again"
            : "Could not reach the booking system",
        watched: bookings.length,
        heldOver,
      });
    }
    const data = await res.json();
    const result = Array.isArray(data?.Result) ? data.Result[0] : data;
    const live = Array.isArray(result?.Bookings) ? result.Bookings : [];
    const checkStatus = result?.CheckStatus ?? result?.TransferStatus ?? null;
    if (checkStatus === "Failed") {
      console.error("Dispatch refused the sweep status check:", result?.Message ?? null, JSON.stringify(bookings.map((b) => b.reference)));
    }

    // The sweep is the floor under all of this: with nobody's screen open on
    // either side, this is what still puts a job in a chauffeur's hands.
    await claimForChauffeurs(live);

    let notified = 0;
    let changed = 0;
    // What happened to each one, so a manual run can be read at a glance
    const details: Record<string, unknown>[] = [];

    // Record that every watched booking was looked at, not just the ones that
    // moved: otherwise there is no way to tell "checked, unchanged" apart from
    // "never looked at"
    const checkedAt = new Date().toISOString();
    await admin
      .from("bookings")
      .update({ status_checked_at: checkedAt })
      .in(
        "reference",
        bookings.map((b) => b.reference as string)
      );

    for (const b of bookings) {
      const match = live.find((x: Record<string, unknown>) => x?.Reference === b.reference);
      const status = typeof match?.BookingStatus === "string" ? match.BookingStatus : "";
      if (!status) {
        details.push({ reference: b.reference, outcome: "not returned by the booking system" });
        continue;
      }
      // Whether the stored status changed is the wrong question to ask. The
      // passenger's own app writes that column too, every time they open their
      // bookings, so a member eager enough to look swallowed their own change
      // and the text was never sent. What matters is what we have told them,
      // which is what notified_status records.
      const moved = status !== b.status;
      if (moved) {
        changed += 1;
        await admin
          .from("bookings")
          .update({ status, status_checked_at: new Date().toISOString() })
          .eq("reference", b.reference);
      }

      const moment = classify(status);
      if (!moment) {
        // Say whether it actually moved. Reading "changed" against a count of
        // zero sent us looking for a bug that was only ever the wording.
        details.push({
          reference: b.reference,
          status,
          moved,
          outcome: "nothing a passenger gains from",
        });
        // Back to an uninteresting state: whatever we said no longer stands
        if (b.notified_status) {
          await admin
            .from("bookings")
            .update({ notified_status: null })
            .eq("reference", b.reference);
        }
        continue;
      }
      if (status === b.notified_status) {
        details.push({ reference: b.reference, status, outcome: "already texted" });
        continue;
      }
      // The chauffeur's own app texts the moment a button is pressed, and this
      // sweep only reads Dispatch every few minutes, so it regularly arrives
      // holding older news than the passenger already has. A journey runs one
      // way: never announce a stage we have already passed.
      if (
        !shouldAnnounce(moment, {
          driverMoment: b.driver_moment as string | null,
          notifiedStatus: b.notified_status as string | null,
        })
      ) {
        details.push({ reference: b.reference, status, outcome: "already past that stage" });
        continue;
      }

      const driver = (match?.Driver as { Name?: string } | undefined)?.Name?.trim() ?? "";
      const car =
        (match?.Vehicle as { Description?: string; Registration?: string } | undefined) ?? {};
      const carText =
        [car.Description, car.Registration].filter(Boolean).join(" ") || (b.vehicle as string) || "";
      const when = ukWhen(b.collection_at as string | null);

      const message =
        moment === "assigned"
          ? `APEXIA VIP: Your chauffeur for ${when} is confirmed${driver ? `. ${driver}` : ""}${
              carText ? `, ${carText}` : ""
            }. We will text again when he sets off.`
          : moment === "onroute"
            // Our own link, so the passenger lands on our map rather than the
            // booking system's tracker
            ? `APEXIA VIP: ${driver || "Your chauffeur"} is on the way for your ${when} collection${
                carText ? `, ${carText}` : ""
              }. Follow the car: ${followLink(b.corporate as string | null)}`
            : moment === "arrived"
              ? `APEXIA VIP: ${driver || "Your chauffeur"} has arrived for your ${when} collection${
                  carText ? `, ${carText}` : ""
                }.`
              : b.subject_to_availability
                // A journey we never promised, now cancelled by the office:
                // say plainly that we could not cover it
                ? `APEXIA VIP: We are very sorry, we have not been able to cover your journey on ${when}. Please reply or email info@apexiavip.com and we will help you find another option.`
                // Cancelled by our team rather than by the member, who would
                // have been cancelling from the app
                : `APEXIA VIP: Your booking for ${when} has been cancelled by our team. If this is unexpected, please email info@apexiavip.com and we will put it right.`;

      // Who hears about it: the member, or for a desk booking the assistant who
      // arranged it plus any passenger who asked to be told directly
      const numbers = new Set<string>();
      if (b.corporate) {
        if (b.user_id) {
          const { data: booker } = await admin
            .from("profiles")
            .select("phone")
            .eq("id", b.user_id as string)
            .maybeSingle();
          if (booker?.phone) numbers.add(booker.phone as string);
        }
        const names = String(b.name ?? "")
          .split(",")
          .map((n) => n.trim().replace(/\s+x\d+$/i, ""))
          .filter(Boolean);
        if (names.length > 0) {
          const { data: people } = await admin
            .from("corporate_passengers")
            .select("name, phone, notify_sms, notify_target")
            .eq("corporate", b.corporate as string)
            .in("name", names);
          for (const p of people ?? []) {
            if (p.notify_sms !== true) continue;
            // Diverted passengers are covered by the assistant's own message
            if (p.notify_target === "booker") continue;
            if (p.phone) numbers.add(p.phone as string);
          }
        }
      } else if (b.phone) {
        numbers.add(b.phone as string);
      }

      // The moment the car is confirmed is when the app earns its place, so a
      // member who has never signed in from it gets one line inviting them,
      // and not again for a month
      let appNudge = "";
      let nudgeUserId: string | null = null;
      if (moment === "assigned" && !b.corporate && b.user_id) {
        const { data: member } = await admin
          .from("profiles")
          .select("app_platform, app_nudged_at")
          .eq("id", b.user_id as string)
          .maybeSingle();
        const nudgedRecently =
          !!member?.app_nudged_at &&
          Date.now() - new Date(member.app_nudged_at as string).getTime() < 30 * 24 * 3600 * 1000;
        if (member && !member.app_platform && !nudgedRecently) {
          appNudge = " Follow your car live in the app: apexiavip.com/app";
          nudgeUserId = b.user_id as string;
        }
      }

      let sentAny = false;
      for (const to of numbers) {
        if (await trySendSms(to, message + appNudge)) sentAny = true;
      }
      if (sentAny && nudgeUserId) {
        await admin
          .from("profiles")
          .update({ app_nudged_at: new Date().toISOString() })
          .eq("id", nudgeUserId);
      }
      details.push({
        reference: b.reference,
        status,
        moment,
        recipients: numbers.size,
        outcome: sentAny ? "texted" : "no number to text",
      });
      if (sentAny) {
        notified += 1;
        await admin
          .from("bookings")
          .update({ notified_status: status })
          .eq("reference", b.reference);
      }
    }

    await recordHeartbeat(admin, "booking-watch", {
      watched: bookings.length,
      heldOver,
      changed,
      notified,
      calledOn,
    });
    return json(200, {
      success: true,
      watched: bookings.length,
      heldOver,
      changed,
      notified,
      calledOn,
      details,
    });
  } catch (error) {
    console.error("booking-watch error:", error);
    return json(500, { success: false, error: "An error occurred" });
  }
});
