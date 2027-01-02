import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.4";
import { followLink, recipientsFor, trySendSms, ukWhen } from "../_shared/notify.ts";
import { concourseBase, concourseKey, statusTransferUrl, transferAuth } from "../_shared/dispatch.ts";
import { upAndRunningNotice } from "../_shared/callOn.ts";
import { belongsTo, phoneKey, type DispatchAnswer } from "../_shared/chauffeurMatch.ts";
import { claimForChauffeurs } from "../_shared/claimChauffeur.ts";
import { pushPublicKey, tellPhones } from "../_shared/tellPhone.ts";
import { minutesOnDuty, type Shift } from "../_shared/hours.ts";
import { ukMonth, ukMonthEnd, ukMonthStart } from "../_shared/ukTime.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const DISPATCH_TRANSFER_REFERENCE = Deno.env.get("DISPATCH_TRANSFER_REFERENCE") ?? "";
// Preferred over the reference for the password; see _shared/dispatch.ts
const DISPATCH_TRANSFER_API_KEY = Deno.env.get("DISPATCH_TRANSFER_API_KEY") ?? "";

/*
 * Does Dispatch still put work on phones?
 *
 * It used to be the only thing that did. A chauffeur's jobs were discovered
 * by asking Dispatch what it had in their name, and that is how the whole
 * fleet got its day. The office works in Concourse now, which sends a job
 * straight here the moment somebody is put on it, so asking Dispatch is no
 * longer how work arrives: it is a second office quietly putting jobs on
 * phones that the first office cannot see, change or call off.
 *
 * The settings are left exactly where they are rather than deleted, because
 * a key that has been thrown away cannot be read back. Setting this to "yes"
 * turns the old road on again, and nothing else has to change.
 */
const DISPATCH_FEEDS_APP = (Deno.env.get("DISPATCH_FEEDS_APP") ?? "").trim().toLowerCase() === "yes";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

/**
 * Tell the office a chauffeur is up and running.
 *
 * The booking team used to find this out by messaging every chauffeur one at
 * a time before every job. Being up is a thing about the person and their
 * day, not about any one journey, so it is said once when they say it and
 * carries their whole screen with it.
 */
const adminClient = () =>
  createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
  );
type Admin = ReturnType<typeof adminClient>;

const tellTheOffice = async (
  admin: Admin,
  driverId: string,
  signedOnAt: string | null,
  jobsToday: { reference: string; passenger: string; collectionAt: string | null }[]
) => {
  const key = Deno.env.get("RESEND_API_KEY");
  if (!key) {
    console.error("RESEND_API_KEY is not configured, so the office was not told");
    return;
  }
  const to = Deno.env.get("CALL_ON_RECIPIENT") ?? "info@apexiavip.com";

  const { data: who } = await admin
    .from("profiles")
    .select("full_name")
    .eq("id", driverId)
    .maybeSingle();

  const { subject, lines } = upAndRunningNotice({
    chauffeur: (who?.full_name as string) ?? "",
    signedOnAt,
    jobsToday,
  });

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      from: "Apexia VIP <info@apexiavip.com>",
      to: [to],
      subject,
      html: lines.map((line) => `<p>${line}</p>`).join(""),
    }),
  });
  if (!res.ok) console.error("up and running email failed", res.status, await res.text());
};

/**
 * Nobody turned up, told to the office while it still matters.
 *
 * A no show is a charge and a conversation with the client, and both go
 * better the same hour than the next morning. The chauffeur is at the kerb
 * with one hand on a phone, so what they type is whatever they have time to
 * type: an empty box still sends, because a no show nobody can be bothered to
 * explain is still a no show the office needs to know about.
 *
 * Never fatal. A chauffeur who has finished with a job must be let go of it
 * whatever our email provider is doing.
 */
const reportNoShow = async (
  admin: Admin,
  args: {
    reference: string;
    chauffeur: string;
    passenger: string;
    collectionAt: string | null;
    vehicle: string;
    corporate: string | null;
    note: string;
    place: string;
  }
) => {
  try {
    const key = Deno.env.get("RESEND_API_KEY");
    if (!key) {
      console.error("RESEND_API_KEY is not configured, so the office was not told of a no show");
      return;
    }
    const to = Deno.env.get("CALL_ON_RECIPIENT") ?? "info@apexiavip.com";
    const esc = (v: string) =>
      v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const row = (label: string, value: string) =>
      value
        ? `<tr><td style="padding: 8px 16px 8px 0; color: #8a8070; font-size: 12px; text-transform: uppercase; letter-spacing: 0.15em; vertical-align: top; white-space: nowrap;">${label}</td><td style="padding: 8px 0;">${esc(
            value
          )}</td></tr>`
        : "";
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        from: "Apexia VIP <info@apexiavip.com>",
        to: [to],
        subject: `No show: ${args.passenger || "passenger"}, ${ukWhen(args.collectionAt)} (${args.reference})`,
        html: `
          <div style="font-family: 'Helvetica Neue', sans-serif; max-width: 600px; margin: 0 auto; background: #0a0a0a; color: #e0d5c4; padding: 40px;">
            <h1 style="font-size: 20px; font-weight: 300; letter-spacing: 0.08em; border-bottom: 1px solid #2a2a2a; padding-bottom: 16px; color: #d0a860;">
              Nobody turned up
            </h1>
            <table style="width: 100%; margin-top: 16px; border-collapse: collapse; font-size: 14px;">
              ${row("Booking", args.reference)}
              ${row("Passenger", args.passenger)}
              ${row("Collection", ukWhen(args.collectionAt))}
              ${row("Chauffeur", args.chauffeur)}
              ${row("Car", args.vehicle)}
              ${row("Desk", args.corporate ?? "")}
              ${row("Where", args.place)}
              ${row("Chauffeur said", args.note || "Nothing written")}
            </table>
            <p style="margin-top: 26px; font-size: 13px; color: #8a8070; line-height: 1.7;">
              The car has been stood down and the job is off the chauffeur's screen.
              Record the outcome and the charge in Concourse.
            </p>
          </div>`,
      }),
    });
    if (!res.ok) console.error("no show email failed", res.status, await res.text());
  } catch (e) {
    console.error("no show email failed", e);
  }
};

/** The steps a chauffeur works through, in the order they happen. */
/**
 * Tell Concourse where a job has got to.
 *
 * Status has only ever travelled one way round. The chauffeur presses On the
 * way, it is written here, and Concourse learned it second hand by asking
 * Dispatch every fifteen minutes what Dispatch had been told. Take Dispatch
 * out of the middle, which is the whole point of Concourse, and the office's
 * live map goes dark while the cars are out.
 *
 * Awaited rather than fired and forgotten, because this isolate can be torn
 * down the moment it answers and a dropped call leaves the map showing a car
 * that came back hours ago. Four seconds, and every failure is swallowed: the
 * chauffeur's own screen must move whatever the office's server is doing.
 *
 * Silent until CONCOURSE_BASE_URL is set, so the office can switch the leg on
 * when it is ready rather than on a deploy.
 */
/**
 * Tell Concourse a chauffeur has signed on, or signed off.
 *
 * The office's Live screen counts who is signed on and told them nobody was,
 * while five chauffeurs were signed on and one had been working since half
 * past six that morning. The count was not wrong about its own table. The
 * shift clock lives here, and Concourse was reading a table of its own that
 * nothing had ever written to, so the screen said "nobody is signed on" with
 * complete confidence. A screen that is confidently wrong is worse than one
 * that is plainly empty: the office stops asking.
 *
 * Awaited, swallowed and brief, exactly like the progress leg. Signing on is
 * what lets a chauffeur start working, so it must never wait on, or be
 * stopped by, the office's server being slow.
 */
/**
 * Tell Concourse where a chauffeur is, with no job attached.
 *
 * Position has only ever been recorded against the job being driven, and
 * only while it ran, so a chauffeur signed on with nothing booked was
 * invisible to the office by design. The desk's question is not "where are
 * the cars on jobs", it is "who have I got and where are they", and they
 * could not answer it.
 */
/**
 * How often the office is told, while a job is running.
 *
 * The phone sends a fix every six seconds so the passenger watches the car
 * move. The office does not need six hundred rows an hour to answer "where is
 * he": the Live screen treats a position as current for twenty minutes, so a
 * minute is well inside what that screen already calls now.
 */
const TELL_OFFICE_EVERY_MS = 60_000;

/**
 * When each chauffeur was last drawn on the office map.
 *
 * Held here rather than in either database because it is throwaway: the worst
 * a lost entry can do is put one extra position on a screen that wanted one
 * anyway. Keyed on the phone number, which is what the office matches on.
 */
const officeToldAt = new Map<string, number>();

const tellConcourseWhereabouts = async (
  phone: string,
  lat: number,
  lng: number,
  heading: number | null,
) => {
  const base = concourseBase();
  if (!base || !phone) return;
  try {
    const reply = await fetch(`${base}/api/driver-position`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Basic ${transferAuth(
          concourseKey() || DISPATCH_TRANSFER_API_KEY,
          DISPATCH_TRANSFER_REFERENCE,
        )}`,
      },
      body: JSON.stringify({ phone, lat, lng, headingDeg: heading, at: new Date().toISOString() }),
      signal: AbortSignal.timeout(4000),
    });
    if (!reply.ok) {
      console.error("Concourse would not take the position", reply.status, await reply.text());
    }
  } catch (e) {
    console.error("Could not reach Concourse with the position", e);
  }
};

const tellConcourseOnDuty = async (on: boolean, phone: string, at: string) => {
  const base = concourseBase();
  if (!base || !phone) return;
  try {
    const reply = await fetch(`${base}/api/driver-shift`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Basic ${transferAuth(
          concourseKey() || DISPATCH_TRANSFER_API_KEY,
          DISPATCH_TRANSFER_REFERENCE,
        )}`,
      },
      body: JSON.stringify({ on: on ? "yes" : "no", phone, at }),
      signal: AbortSignal.timeout(4000),
    });
    if (!reply.ok) {
      console.error("Concourse would not take the sign on", reply.status, await reply.text());
    }
  } catch (e) {
    console.error("Could not reach Concourse with the sign on", e);
  }
};

/**
 * Tell Concourse what a chauffeur standing by is doing.
 *
 * Faz, 2 January: "Sometimes we have drivers on standby, and they have no
 * jobs. Should we have something where they have a comments box or a standby,
 * and they click and they just type in where they're going?" The office's
 * Live screen already drew him and already called him standing by; this is
 * the line of text that makes the pin worth reading.
 *
 * Awaited, swallowed and brief, like its neighbours. The chauffeur's own
 * screen must move whatever the office's server is doing.
 */
const tellConcourseStandby = async (phone: string, doing: string) => {
  const base = concourseBase();
  if (!base || !phone) return;
  try {
    const reply = await fetch(`${base}/api/driver-standby`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Basic ${transferAuth(
          concourseKey() || DISPATCH_TRANSFER_API_KEY,
          DISPATCH_TRANSFER_REFERENCE,
        )}`,
      },
      body: JSON.stringify({ phone, doing }),
      signal: AbortSignal.timeout(4000),
    });
    if (!reply.ok) {
      console.error("Concourse would not take the standby note", reply.status, await reply.text());
    }
  } catch (e) {
    console.error("Could not reach Concourse with the standby note", e);
  }
};

const tellConcourse = async (reference: string, kind: string, phone: string) => {
  const base = concourseBase();
  if (!base || !phone) return;
  try {
    const reply = await fetch(`${base}/api/driver-status`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Basic ${transferAuth(
          concourseKey() || DISPATCH_TRANSFER_API_KEY,
          DISPATCH_TRANSFER_REFERENCE,
        )}`,
      },
      body: JSON.stringify({ reference, kind, phone, at: new Date().toISOString() }),
      signal: AbortSignal.timeout(4000),
    });
    if (!reply.ok) {
      console.error("Concourse would not take the step", reply.status, await reply.text());
    }
  } catch (e) {
    console.error("Could not reach Concourse with the step", e);
  }
};

/**
 * Ask Concourse to take a declined job back.
 *
 * Unlike tellConcourse this one has to be allowed to fail out loud. A chauffeur
 * told their decline went through, on a job the office still has them down for,
 * is worse than no decline button at all: nobody is coming and nobody knows.
 * So the phone only records a decline once the office has taken it.
 */
const declineAtConcourse = async (
  reference: string,
  phone: string,
  note: string,
): Promise<{ ok: boolean; why: string }> => {
  const base = concourseBase();
  if (!base) return { ok: false, why: "The office has not switched this on yet" };
  if (!phone) return { ok: false, why: "Your profile has no mobile number the office can match" };
  try {
    const reply = await fetch(`${base}/api/driver-decline`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Basic ${transferAuth(
          concourseKey() || DISPATCH_TRANSFER_API_KEY,
          DISPATCH_TRANSFER_REFERENCE,
        )}`,
      },
      body: JSON.stringify({ reference, phone, note }),
      signal: AbortSignal.timeout(8000),
    });
    if (reply.ok) return { ok: true, why: "" };
    const said = await reply.json().catch(() => ({}));
    return { ok: false, why: (said as { message?: string }).message || "The office could not take it back" };
  } catch (e) {
    console.error("Could not reach Concourse to decline", e);
    return { ok: false, why: "Could not reach the office. Ring them rather than leave it." };
  }
};

const PROGRESS_KINDS = ["en_route", "arrived", "pob", "waiting", "clear", "no_show"] as const;
type Progress = (typeof PROGRESS_KINDS)[number];

/**
 * The two ways a job stops being worked.
 *
 * Cleared means it ran. No show means the car was there and the passenger was
 * not. They are different things to tell the office and different lines on an
 * invoice, but everywhere the phone asks "is this job over" they are the same
 * answer: it stops reporting where the car is, it comes off the screen, and
 * the next job is the chauffeur's.
 */
const ENDED: readonly string[] = ["clear", "no_show"];
const hasEnded = (status: string | null | undefined) => ENDED.includes(status ?? "");

/**
 * How far before a month a shift can have started and still count in it.
 *
 * A night shift beginning at eleven on the last of the month is worked in
 * the month that follows, and the hours helper only counts the part inside
 * the window. Reaching back a day is enough to catch it without dragging in
 * a fortnight of forgotten sign offs.
 */
const MAX_OPEN_SHIFT_MS = 24 * 60 * 60 * 1000;

/**
 * How far ahead the day's work is listed when a chauffeur says they are up.
 * Far enough to cover a night shift, short enough not to read as a rota.
 */
const UP_COVERS_HOURS = 20;

/** How long a finished job stays on the chauffeur's screen. */
const KEEP_CLEARED_HOURS = 12;

/**
 * How long a chauffeur has to take back a clear they did not mean. The office
 * is not told about a job until this has passed, so an undo within it leaves
 * no trace anywhere but our own log.
 */
const UNDO_CLEAR_MINUTES = 30;

/** How far either side of now a job is worth picking up from Dispatch. */
const DISCOVER_BEHIND_HOURS = 12;
const DISCOVER_AHEAD_HOURS = 48;

/**
 * How far back a job can sit and still belong on today's screen.
 *
 * A job only leaves the screen once it is cleared, and a chauffeur who
 * finishes without tapping clear leaves it there for good. Nothing used to
 * bound this, so on 26 December 2026 a job from 21 October was still at the
 * top of a chauffeur's day, stuck part way through, with that morning's work
 * pushed down behind it. He could not shift it himself: there is no way to
 * clear somebody else's forgotten job from a phone.
 *
 * So the day is what is in front of a chauffeur, not everything they have
 * ever been given. The same twelve hours Dispatch is asked about, because a
 * collection that old is the oldest thing that can still be in progress: an
 * overnight airport run started at eleven is ten hours old by nine. Anything
 * older was somebody's yesterday and is the office's to sort out, not a
 * chauffeur's to look at while driving.
 */
const DAY_BEHIND_HOURS = DISCOVER_BEHIND_HOURS;

/**
 * How far ahead a chauffeur can see their own diary while off duty. A week,
 * because the request that prompted it was about preparing for a named
 * passenger the day before, and because a chauffeur with Saturday 6am on
 * Monday arranges their week around it.
 */
const DIARY_AHEAD_DAYS = 7;

/**
 * Dispatch refuses a status check within thirty seconds of the last one for
 * the same booking, and refuses the whole request when one booking in it is
 * too soon.
 *
 * This asked about every booking in a sixty hour window, once a minute, for
 * every chauffeur signed on, and recorded nothing. So one phone on a kerb
 * held a lock on every reference in the diary, the five minute sweep walked
 * into it believing the column, and the travel desk lost the chauffeur's name
 * off a City job with a VVIP in the air. Keep these in step with
 * booking-watch and src/lib/bookingLive.ts.
 */
const DISPATCH_RECHECK_MS = 30_000;
const RECHECK_MARGIN_MS = 5_000;

/**
 * How many bookings one ask may carry.
 *
 * There was no limit at all, so the request grew with the diary and would
 * have failed outright on a busy match week, silently, taking every
 * chauffeur's new jobs with it.
 */
const MAX_ASKED = 60;

/**
 * The longest a standby note can be.
 *
 * Faz's examples on 2 January were "a car wash", "picking things up", "going
 * to cash and carries": three or four words each. The cap is here because the
 * note is read off a map pin and a card on the office's desk, not to ration
 * what anybody has to say. Concourse holds the same figure.
 */
const STANDBY_NOTE_MAX = 80;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const admin = adminClient();

    const token = req.headers.get("Authorization")?.replace("Bearer ", "");
    if (!token) return json(401, { error: "Not authenticated" });
    const { data: userData, error: userError } = await admin.auth.getUser(token);
    if (userError || !userData?.user) return json(401, { error: "Not authenticated" });
    const user = userData.user;

    const { data: profile } = await admin
      .from("profiles")
      .select("status, is_driver, full_name, phone")
      .eq("id", user.id)
      .maybeSingle();
    if (!profile || profile.status !== "active") return json(403, { error: "Account not active" });
    if (profile.is_driver !== true) return json(403, { error: "Not a driver account" });

    const body = await req.json().catch(() => ({}));
    const action = typeof body.action === "string" ? body.action : "today";

    // --- Shift clock: ours alone, and the basis of the timesheet ---
    if (action === "shift_start" || action === "shift_end") {
      const { data: open } = await admin
        .from("driver_shifts")
        .select("id, started_at, up_at")
        .eq("driver_id", user.id)
        .is("ended_at", null)
        .maybeSingle();

      if (action === "shift_start") {
        const phone = (profile.phone as string) ?? "";
        if (open) {
          // Already on here, but the office may have missed it, and saying so
          // again costs nothing: Concourse treats a second yes as no change.
          await tellConcourseOnDuty(true, phone, open.started_at as string);
          return json(200, { success: true, shift: open });
        }
        const { data: created, error } = await admin
          .from("driver_shifts")
          .insert({ driver_id: user.id })
          .select("id, started_at, up_at")
          .single();
        if (error) throw error;
        await tellConcourseOnDuty(true, phone, (created?.started_at as string) ?? new Date().toISOString());
        return json(200, { success: true, shift: created });
      }

      if (!open) return json(200, { success: true, shift: null });
      const endedAt = new Date().toISOString();
      const { error } = await admin
        .from("driver_shifts")
        .update({ ended_at: endedAt })
        .eq("id", open.id);
      if (error) throw error;
      await tellConcourseOnDuty(false, (profile.phone as string) ?? "", endedAt);
      return json(200, { success: true, shift: null });
    }

    /*
     * Where a chauffeur is while signed on with nothing booked.
     *
     * Kept apart from "position", which belongs to a job and is what the
     * passenger watches. This one carries no reference, goes nowhere near a
     * booking row, and is only ever passed to the office. A chauffeur who is
     * not signed on is not reporting: the shift is the consent.
     */
    if (action === "whereabouts") {
      const lat = typeof body.lat === "number" && Number.isFinite(body.lat) ? body.lat : null;
      const lng = typeof body.lng === "number" && Number.isFinite(body.lng) ? body.lng : null;
      if (lat === null || lng === null) return json(400, { error: "No position" });
      if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
        return json(400, { error: "Position out of range" });
      }
      const { data: open } = await admin
        .from("driver_shifts")
        .select("id")
        .eq("driver_id", user.id)
        .is("ended_at", null)
        .maybeSingle();
      if (!open) return json(200, { success: true, reported: false });

      const heading =
        typeof body.heading === "number" && Number.isFinite(body.heading) ? body.heading : null;
      await tellConcourseWhereabouts((profile.phone as string) ?? "", lat, lng, heading);
      return json(200, { success: true, reported: true });
    }

    // --- Moving a job on: en route, arrived, on board, waiting, clear ---
    if (action === "progress") {
      const reference = typeof body.reference === "string" ? body.reference.trim().slice(0, 80) : "";
      const kind = typeof body.kind === "string" ? body.kind : "";
      if (!reference) return json(400, { error: "Which job?" });
      if (!PROGRESS_KINDS.includes(kind as Progress)) {
        return json(400, { error: "Unknown step" });
      }

      // Only the chauffeur the job belongs to may move it on
      const { data: job } = await admin
        .from("bookings")
        .select("reference, driver_id, desk_driver_id, driver_moment, corporate, user_id, name, phone, collection_at, vehicle, driver_status")
        .eq("reference", reference)
        .maybeSingle();
      if (!belongsTo(job, user.id)) {
        return json(403, { error: "That job is not assigned to you" });
      }
      // belongsTo already answers false for a missing job; this only tells the
      // type checker what the guard above has already established.
      if (!job) return json(403, { error: "That job is not assigned to you" });

      // A job is not workable before its day. The screen already knows this,
      // but a chauffeur on an older build of the app is still shown the
      // buttons, and one mis-tap tells the desk and the passenger that a car
      // is on its way days early. The only way back from that is a phone
      // call, so the rule is kept here too, where no app can get round it.
      //
      // Two exceptions, matching the screen exactly: a job already under way
      // stays his past midnight, and a job with no collection time counts as
      // today because the office is still filling those in. Accepting a job
      // is not starting it, so it does not count as under way.
      const started = ["en_route", "arrived", "pob", "waiting"]
        .includes(String(job.driver_status ?? ""));
      const londonDay = (d: Date) => d.toLocaleDateString("en-GB", { timeZone: "Europe/London" });
      const onItsDay = !job.collection_at
        || londonDay(new Date(job.collection_at as string)) === londonDay(new Date());
      if (!started && !onItsDay) {
        return json(409, {
          error: "That job is not until its own day. Nothing has been sent to the office.",
        });
      }

      // A job cannot be worked off duty. The shift clock is the timesheet, so
      // a job progressed without one would be hours nobody is paid for.
      const { data: onDuty } = await admin
        .from("driver_shifts")
        .select("id")
        .eq("driver_id", user.id)
        .is("ended_at", null)
        .maybeSingle();
      if (!onDuty) return json(409, { error: "Sign on before starting a job" });

      /*
       * A man driving a passenger is not at the car wash any more.
       *
       * The standby note says what a chauffeur with no job is doing, and the
       * moment he has one it stops being true. Left there, his own screen and
       * the office's map would both read "car wash" over a car carrying a
       * client. Swallowed, because nothing about a note may stop a job.
       */
      await admin
        .from("driver_shifts")
        .update({ doing: null, doing_at: null })
        .eq("id", onDuty.id)
        .then(({ error }) => {
          if (error) console.error("could not clear the standby note", user.id, error);
        });

      const lat = typeof body.lat === "number" && Number.isFinite(body.lat) ? body.lat : null;
      const lng = typeof body.lng === "number" && Number.isFinite(body.lng) ? body.lng : null;

      // Where the job has got to is what the chauffeur's screen and the
      // passenger both depend on, so it is written first. A problem keeping
      // the history must never stop someone finishing a job.
      const { error: statusError } = await admin
        .from("bookings")
        .update({
          driver_status: kind,
          driver_status_at: new Date().toISOString(),
          // A finished job keeps no record of where the chauffeur is
          ...(hasEnded(kind)
            ? { driver_lat: null, driver_lng: null, driver_position_at: null }
            : {}),
        })
        .eq("reference", reference);
      if (statusError) throw statusError;

      // And the office's own board, which no longer has Dispatch to learn it
      // from. Never allowed to fail the chauffeur's press.
      await tellConcourse(reference, kind, (profile.phone as string) ?? "");

      if (hasEnded(kind)) {
        const { error: etaClear } = await admin
          .from("bookings")
          .update({ driver_eta_at: null })
          .eq("reference", reference);
        if (etaClear) console.error("Could not clear the arrival estimate:", etaClear);
      }

      const { error: logError } = await admin.from("booking_waypoints").insert({
        booking_reference: reference,
        driver_id: user.id,
        kind,
        place: typeof body.place === "string" ? body.place.trim().slice(0, 200) : "",
        note: typeof body.note === "string" ? body.note.trim().slice(0, 500) : "",
        lat,
        lng,
      });
      if (logError) console.error("Could not record the stop:", logError);

      // Nobody is texted about a no show. A passenger who is simply late and
      // on their way would get a message telling them they never came, and a
      // passenger who really did stand the car up is not the person we need
      // to reach. The office is.
      if (kind === "no_show") {
        await reportNoShow(admin, {
          reference,
          chauffeur: (profile.full_name as string)?.trim() || "",
          passenger: (job.name as string) ?? "",
          collectionAt: job.collection_at as string | null,
          vehicle: (job.vehicle as string) ?? "",
          corporate: job.corporate as string | null,
          note: typeof body.note === "string" ? body.note.trim().slice(0, 500) : "",
          place: typeof body.place === "string" ? body.place.trim().slice(0, 200) : "",
        });
      }

      // The two moments a passenger wants to hear about. Sent from here rather
      // than left to the Dispatch watcher, which only runs every five minutes
      // and would have the passenger still waiting indoors.
      const moment = kind === "en_route" ? "onroute" : kind === "arrived" ? "arrived" : null;
      if (moment && job.driver_moment !== moment) {
        const who = (profile.full_name as string)?.trim() || "Your chauffeur";
        const when = ukWhen(job.collection_at as string | null);
        const car = (job.vehicle as string) || "";
        // The link is ours. On a phone with the app it opens there, and on
        // any other phone it opens the same live map on the website. A
        // passenger is never sent to the booking system's own tracker.
        // It has to be the www host: the apex redirects, and neither Apple
        // nor Android follows a redirect when checking who owns a domain.
        const follow = followLink(job.corporate as string | null);
        const message =
          moment === "onroute"
            ? `APEXIA VIP: ${who} is on the way for your ${when} collection${car ? `, ${car}` : ""}. Follow the car: ${follow}`
            : `APEXIA VIP: ${who} has arrived for your ${when} collection${car ? `, ${car}` : ""} and is waiting for you.`;
        let sentAny = false;
        for (const to of await recipientsFor(admin, job)) {
          if (await trySendSms(to, message)) sentAny = true;
        }
        if (sentAny) {
          await admin
            .from("bookings")
            .update({ driver_moment: moment })
            .eq("reference", reference);
        }
      }

      return json(200, { success: true, reference, driver_status: kind });
    }

    // --- A chauffeur's own month ---
    /**
     * Hours worked this month, against what they are contracted to.
     *
     * Counted by the same rule accounts are sent, out of _shared/hours.ts,
     * because a chauffeur reading one number in the app and being paid on
     * another is worse than showing him nothing.
     *
     * A month nobody has set a contract for says so. Reporting somebody as
     * having worked ninety two hours of none would be a different lie.
     */
    if (action === "hours") {
      const month =
        typeof body.month === "string" && /^\d{4}-\d{2}$/.test(body.month)
          ? body.month
          : ukMonth(new Date());
      const from = ukMonthStart(month);
      const to = ukMonthEnd(month);

      const { data: shifts } = await admin
        .from("driver_shifts")
        .select("started_at, ended_at")
        .eq("driver_id", user.id)
        .gte("started_at", new Date(from.getTime() - MAX_OPEN_SHIFT_MS).toISOString())
        .lt("started_at", to.toISOString())
        .order("started_at");

      const worked = minutesOnDuty((shifts ?? []) as Shift[], from, to);
      // Contracted hours arrive with their migration, which lands after the
      // function does, and a chauffeur must still see what he has worked
      const { data: me } = await admin
        .from("profiles")
        .select("contracted_hours_monthly")
        .eq("id", user.id)
        .maybeSingle();

      return json(200, {
        success: true,
        month,
        minutes: Math.round(worked.minutes),
        contractedHours: (me?.contracted_hours_monthly as number | null) ?? null,
        stillOpen: worked.stillOpen,
        capped: worked.capped,
        neverClosed: worked.neverClosed,
      });
    }

    // --- A note on the job, written as it happens ---
    /**
     * Anything worth recording that is not a step.
     *
     * Faz asked for it: drinks bought and paid for on an Amex, a wait nobody
     * booked, a change the passenger made in the car. It goes in the same
     * list as the steps, in the order it happened, and travels with the job
     * to the office and to accounts.
     *
     * Editable until the office has been sent the job, because a note is
     * written one-handed at a kerb and the first go is rarely the right one.
     * After that it is a record, and a record that can be rewritten after it
     * has been acted on is not a record.
     */
    if (action === "note" || action === "note_edit") {
      const text = typeof body.note === "string" ? body.note.trim().slice(0, 500) : "";
      if (!text) return json(400, { error: "Nothing to record" });

      if (action === "note") {
        const reference =
          typeof body.reference === "string" ? body.reference.trim().slice(0, 80) : "";
        if (!reference) return json(400, { error: "Which job?" });
        const { data: job } = await admin
          .from("bookings")
          .select("reference, driver_id, desk_driver_id")
          .eq("reference", reference)
          .maybeSingle();
        if (!belongsTo(job, user.id)) {
          return json(403, { error: "That job is not assigned to you" });
        }
        const { error } = await admin.from("booking_waypoints").insert({
          booking_reference: reference,
          driver_id: user.id,
          kind: "note",
          place: "",
          note: text,
        });
        if (error) {
          console.error("note not saved", reference, error);
          return json(500, { error: "That note would not save. Try once more." });
        }
        return json(200, { success: true });
      }

      const id = typeof body.id === "string" ? body.id : "";
      if (!id) return json(400, { error: "Which note?" });
      const { data: entry } = await admin
        .from("booking_waypoints")
        .select("id, booking_reference, driver_id, kind")
        .eq("id", id)
        .maybeSingle();
      if (!entry || entry.driver_id !== user.id || entry.kind !== "note") {
        return json(403, { error: "That note is not yours" });
      }
      const { data: job } = await admin
        .from("bookings")
        .select("job_report_sent_at")
        .eq("reference", entry.booking_reference as string)
        .maybeSingle();
      if (job?.job_report_sent_at) {
        return json(400, {
          error: "The office has already been sent this job. Ring them to change it.",
        });
      }
      const { error } = await admin
        .from("booking_waypoints")
        .update({ note: text })
        .eq("id", id)
        .eq("driver_id", user.id);
      if (error) {
        console.error("note not changed", id, error);
        return json(500, { error: "That change would not save. Try once more." });
      }
      return json(200, { success: true });
    }

    // --- Answering a call on ---
    /**
     * The chauffeur saying they are up and running.
     *
     * The booking team message every chauffeur before every job to find this
     * out and then chase the ones who do not reply. One tap is the whole of
     * that conversation. It is asked for the moment they sign on, because
     * being up is about them and their day rather than about any one job,
     * and it cannot be said before signing on: a chauffeur who is up but has
     * no timesheet running is the confusion this is meant to end.
     */
    if (action === "shift_up") {
      const { data: open } = await admin
        .from("driver_shifts")
        .select("id, started_at, up_at")
        .eq("driver_id", user.id)
        .is("ended_at", null)
        .maybeSingle();
      if (!open) return json(400, { error: "Sign on first, then say you are up." });
      // Pressed twice, which on a cold morning with gloves on is ordinary
      if (open.up_at) return json(200, { success: true, shift: open });

      const upAt = new Date().toISOString();
      const { data: shift, error } = await admin
        .from("driver_shifts")
        .update({ up_at: upAt })
        .eq("id", open.id)
        .select("id, started_at, up_at")
        .single();
      if (error) {
        console.error("could not record that they are up", user.id, error);
        return json(500, {
          error: "That would not save. Ring the office rather than leave them wondering.",
        });
      }

      // What they have in front of them, which goes to the office with the
      // news so the desk can see the day is covered without opening anything
      const { data: theirs } = await admin
        .from("bookings")
        .select("reference, name, collection_at, chauffeur_ack_at")
        .eq("driver_id", user.id)
        .not("status", "in", '("Cancelled","Failed")')
        .gte("collection_at", new Date(Date.now() - 2 * 3600 * 1000).toISOString())
        .lte("collection_at", new Date(Date.now() + UP_COVERS_HOURS * 3600 * 1000).toISOString())
        .order("collection_at");
      const jobs = theirs ?? [];

      // Saying they are up answers whatever the office called them on for, so
      // the two hour and one hour nudges stop rather than carry on asking a
      // question that has been answered.
      const unanswered = jobs
        .filter((job) => !job.chauffeur_ack_at)
        .map((job) => job.reference as string);
      if (unanswered.length > 0) {
        const { error: ackError } = await admin
          .from("bookings")
          .update({ chauffeur_ack_at: upAt, chauffeur_ack: "awake" })
          .in("reference", unanswered);
        if (ackError) console.error("call ons not answered by being up", ackError);
      }

      // The office asked to hear this as it happens. It is sent after the
      // answer is saved, and never fails the answer: the chauffeur has done
      // their part and must not be left pressing the button again because an
      // email provider was having a bad morning.
      try {
        await tellTheOffice(
          admin,
          user.id,
          (open.started_at as string) ?? null,
          jobs.map((job) => ({
            reference: (job.reference as string) ?? "",
            passenger: (job.name as string) ?? "",
            collectionAt: (job.collection_at as string) ?? null,
          }))
        );
      } catch (err) {
        console.error("up and running, but the office was not told", user.id, err);
      }

      return json(200, { success: true, shift });
    }

    /**
     * What a chauffeur with no job is doing.
     *
     * Faz, 2 January: "Sometimes we have drivers on standby, and they have no
     * jobs. Should we have something where they have a comments box or a
     * standby, and they click and they just type in where they're going? It
     * could be a car wash, it could be picking things up, it could be going
     * to cash and carries, it could be anything."
     *
     * The office's Live screen already drew a standby chauffeur on the map
     * and already called him standing by. What it could not say is what he
     * was standing by doing, so the desk rang round to find out.
     *
     * An empty note clears it, which is how finishing at the car wash is
     * said. It needs an open shift: a note is not a timesheet, and a man
     * signed off is not standing by, he has gone home.
     */
    if (action === "standby") {
      const doing = typeof body.doing === "string"
        // Flattened as well as cut, because this is read off a map pin and a
        // card on the desk and a pasted paragraph would push the rest off it.
        ? body.doing.replace(/\s+/g, " ").trim().slice(0, STANDBY_NOTE_MAX)
        : "";

      const { data: open } = await admin
        .from("driver_shifts")
        .select("id")
        .eq("driver_id", user.id)
        .is("ended_at", null)
        .maybeSingle();
      if (!open) return json(409, { error: "Sign on first, then say what you are doing." });

      const doingAt = doing ? new Date().toISOString() : null;
      const { error } = await admin
        .from("driver_shifts")
        // Cleared together. A note with no hour against it reads on the desk
        // as something said at an unknown time, which is worse than nothing.
        .update({ doing: doing || null, doing_at: doingAt })
        .eq("id", open.id);
      if (error) {
        console.error("could not record what they are doing", user.id, error);
        return json(500, { error: "That would not save. Try again in a moment." });
      }

      await tellConcourseStandby((profile.phone as string) ?? "", doing);

      return json(200, { success: true, doing: doing || null, doing_at: doingAt });
    }

    // --- Where the car is, while a job is running ---
    /**
     * Where an hourly hire is going next, as the passenger just said.
     *
     * The chauffeur does not know this when the job starts. Recording it here
     * is what puts the address on the job for the office and for accounts: a
     * hire that wandered round Cheshire all afternoon ends the day with every
     * place it actually went, in order.
     */
    if (action === "destination") {
      const reference = typeof body.reference === "string" ? body.reference.trim().slice(0, 80) : "";
      const place = typeof body.place === "string" ? body.place.trim().slice(0, 200) : "";
      if (!reference || !place) return json(400, { error: "Where to?" });
      const lat = typeof body.lat === "number" && Number.isFinite(body.lat) ? body.lat : null;
      const lng = typeof body.lng === "number" && Number.isFinite(body.lng) ? body.lng : null;

      // Only the chauffeur the job belongs to, and only while it is running
      const { data: job } = await admin
        .from("bookings")
        .select("reference, driver_id, desk_driver_id, driver_status")
        .eq("reference", reference)
        .maybeSingle();
      if (!belongsTo(job, user.id)) {
        return json(403, { error: "That job is not assigned to you" });
      }
      // belongsTo already answers false for a missing job; this only tells the
      // type checker what the guard above has already established.
      if (!job) return json(403, { error: "That job is not assigned to you" });
      if (hasEnded(job.driver_status as string)) {
        return json(409, { error: "That job is finished" });
      }

      const { error } = await admin.from("booking_waypoints").insert({
        booking_reference: reference,
        driver_id: user.id,
        kind: "destination",
        place,
        note: "",
        lat,
        lng,
      });
      if (error) {
        // This came back to a chauffeur mid-job as "something went wrong",
        // which named nothing and left nothing to look at afterwards. The
        // address is the whole of an hourly hire, so a failure here is worth
        // saying out loud and worth finding in a log.
        console.error("destination not saved", reference, place, error);
        return json(500, {
          error: "That address would not save. Try once more, then tell the office.",
        });
      }
      return json(200, { success: true });
    }

    if (action === "position") {
      const reference = typeof body.reference === "string" ? body.reference.trim().slice(0, 80) : "";
      const lat = typeof body.lat === "number" && Number.isFinite(body.lat) ? body.lat : null;
      const lng = typeof body.lng === "number" && Number.isFinite(body.lng) ? body.lng : null;
      if (!reference || lat === null || lng === null) return json(400, { error: "No position" });
      if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
        return json(400, { error: "Position out of range" });
      }
      // Only the chauffeur on the job, and only while it is still running, so
      // nothing is recorded once a job is finished
      const { error } = await admin
        .from("bookings")
        .update({
          driver_lat: lat,
          driver_lng: lng,
          driver_position_at: new Date().toISOString(),
        })
        .eq("reference", reference)
        .eq("driver_id", user.id)
        .not("driver_status", "in", "(clear,no_show)");
      if (error) throw error;

      // The arrival time the chauffeur's own navigation is working to, so the
      // passenger reads the same number rather than ringing to ask. Written
      // on its own and never fatal: losing an estimate must never cost us the
      // position, which is the thing the map actually needs.
      const etaSeconds =
        typeof body.etaSeconds === "number" && Number.isFinite(body.etaSeconds)
          ? Math.max(0, Math.min(body.etaSeconds, 6 * 60 * 60))
          : null;
      const { error: etaError } = await admin
        .from("bookings")
        .update({
          driver_eta_at:
            etaSeconds === null
              ? null
              : new Date(Date.now() + etaSeconds * 1000).toISOString(),
        })
        .eq("reference", reference)
        .eq("driver_id", user.id)
        .not("driver_status", "in", "(clear,no_show)");
      if (etaError) console.error("Could not record the arrival estimate:", etaError);

      /*
       * And tell the office, which this leg never did.
       *
       * Irfan drove on New Year's Day with On board showing against the job
       * and the office map had no car on it anywhere. Position while a job
       * runs was written onto the booking for the passenger to watch and went
       * no further, and the whereabouts leg that feeds the office map switches
       * itself off the moment a job starts, on the reasoning that the better
       * reporting had taken over. It had not: it was pointed at a different
       * database. So a chauffeur left the Live screen at the exact moment he
       * began driving, which is the one moment the desk needs him on it.
       *
       * No heading, because this leg was only ever asked for two numbers and
       * adding a third to what the phone sends would need a release on each
       * store before it reached anybody.
       */
      const tellPhone = (profile.phone as string) ?? "";
      if (tellPhone && Date.now() - (officeToldAt.get(tellPhone) ?? 0) > TELL_OFFICE_EVERY_MS) {
        officeToldAt.set(tellPhone, Date.now());
        await tellConcourseWhereabouts(tellPhone, lat, lng, null);
      }

      return json(200, { success: true });
    }

    // --- Taking back a clear pressed by mistake ---
    if (action === "undo_clear") {
      const reference = typeof body.reference === "string" ? body.reference.trim().slice(0, 80) : "";
      if (!reference) return json(400, { error: "Which job?" });

      const { data: job } = await admin
        .from("bookings")
        .select("reference, driver_id, desk_driver_id, driver_status, driver_status_at, job_report_sent_at")
        .eq("reference", reference)
        .maybeSingle();
      if (!belongsTo(job, user.id)) {
        return json(403, { error: "That job is not assigned to you" });
      }
      // belongsTo already answers false for a missing job; this only tells the
      // type checker what the guard above has already established.
      if (!job) return json(403, { error: "That job is not assigned to you" });
      if (!hasEnded(job.driver_status as string)) {
        return json(400, { error: "That job is not finished" });
      }
      if (job.job_report_sent_at) {
        return json(400, {
          error: "The office has already been sent this job. Call them to change it.",
        });
      }
      const clearedAt = job.driver_status_at ? Date.parse(job.driver_status_at as string) : 0;
      if (!clearedAt || Date.now() - clearedAt > UNDO_CLEAR_MINUTES * 60 * 1000) {
        return json(400, {
          error: `That can only be taken back within ${UNDO_CLEAR_MINUTES} minutes.`,
        });
      }

      await admin
        .from("booking_waypoints")
        .delete()
        .eq("booking_reference", reference)
        .eq("driver_id", user.id)
        .in("kind", ENDED as string[]);

      // Put the job back to wherever it had got to before it was cleared
      const { data: remaining } = await admin
        .from("booking_waypoints")
        .select("kind, recorded_at")
        .eq("booking_reference", reference)
        .eq("driver_id", user.id)
        .in("kind", PROGRESS_KINDS as unknown as string[])
        .order("recorded_at", { ascending: false })
        .limit(1);
      const back = (remaining?.[0]?.kind as string | undefined) ?? null;

      const { error } = await admin
        .from("bookings")
        .update({ driver_status: back, driver_status_at: new Date().toISOString() })
        .eq("reference", reference);
      if (error) throw error;
      return json(200, { success: true, driver_status: back });
    }

    if (action === "waypoint_undo") {
      const id = typeof body.id === "string" ? body.id : "";
      if (!id) return json(400, { error: "Which entry?" });
      // Only the driver's own, and only while it is fresh enough to be a slip
      const { error } = await admin
        .from("booking_waypoints")
        .delete()
        .eq("id", id)
        .eq("driver_id", user.id)
        .gte("recorded_at", new Date(Date.now() - 10 * 60 * 1000).toISOString());
      if (error) throw error;
      return json(200, { success: true });
    }

    // --- Sending their own paperwork in ---
    //
    // A renewed badge used to reach the office as a photograph in somebody's
    // messages, which meant a person in the office had to notice it, save it
    // and file it. Here it goes straight onto their chauffeur record, where
    // the expiry that decides whether they can be given work already lives.
    //
    // The picture is shrunk on the phone before it gets here. This is only
    // the carrier: the transfer key is a server secret and the chauffeur's
    // own phone never sees it.
    if (action === "respond") {
      const reference = typeof body.reference === "string" ? body.reference.trim().slice(0, 80) : "";
      const said = typeof body.answer === "string" ? body.answer : "";
      const answer = said === "accept" ? "accepted" : said === "decline" ? "declined" : "";
      if (!reference) return json(400, { error: "Which job?" });
      if (!answer) return json(400, { error: "Say whether you are taking it" });

      const { data: job } = await admin
        .from("bookings")
        .select("reference, driver_id, desk_driver_id, driver_status, driver_response")
        .eq("reference", reference)
        .maybeSingle();
      if (!belongsTo(job, user.id)) {
        return json(403, { error: "That job is not assigned to you" });
      }
      if (!job) return json(403, { error: "That job is not assigned to you" });

      const note = typeof body.note === "string" ? body.note.trim().slice(0, 500) : "";
      const at = new Date().toISOString();

      if (answer === "accepted") {
        const { error } = await admin
          .from("bookings")
          .update({
            driver_response: "accepted",
            driver_response_at: at,
            driver_response_by: user.id,
            driver_response_note: note || null,
            // Taking a job is the first step of working it, but only if
            // nothing has happened yet. A chauffeur who set off before
            // pressing Accept must not be dragged back to the start.
            ...(job.driver_status ? {} : { driver_status: "accepted", driver_status_at: at }),
          })
          .eq("reference", reference);
        if (error) {
          console.error("could not record the acceptance", reference, error);
          return json(500, { error: "That would not save. Try again." });
        }
        await tellConcourse(reference, "accepted", (profile.phone as string) ?? "");
        return json(200, { ok: true, answer: "accepted" });
      }

      // Already under way is abandoning it, not declining it, and that is a
      // phone call to a person rather than a button on a screen.
      if (["en_route", "arrived", "pob"].includes(String(job.driver_status ?? ""))) {
        return json(409, { error: "You have already started this job. Ring the office." });
      }

      // The office is asked first and the phone only records it once they
      // have taken it back, so a job never falls down the gap between the two.
      const taken = await declineAtConcourse(reference, (profile.phone as string) ?? "", note);
      if (!taken.ok) return json(502, { error: taken.why });

      const { error } = await admin
        .from("bookings")
        .update({
          driver_response: "declined",
          driver_response_at: at,
          driver_response_by: user.id,
          driver_response_note: note || null,
          driver_status: null,
          driver_status_at: null,
        })
        .eq("reference", reference);
      if (error) console.error("the office took it back but the phone did not record it", reference, error);
      return json(200, { ok: true, answer: "declined" });
    }

    if (action === "document_send") {
      const base = concourseBase();
      if (!base) {
        return json(503, { error: "The office has not switched this on yet" });
      }

      const kind = typeof body.kind === "string" ? body.kind.trim().slice(0, 80) : "";
      if (!kind) return json(400, { error: "Say what the document is" });

      const file = typeof body.file === "string" ? body.file : "";
      if (!file) return json(400, { error: "No photograph was attached" });

      // Their own number is how Concourse finds their record, and it comes
      // from the profile we have already authenticated, never from the body:
      // a number sent up from the app would let anyone file a document
      // against anybody.
      if (!phoneKey(profile.phone as string)) {
        return json(400, { error: "Your profile has no mobile number the office can match" });
      }

      const reply = await fetch(`${base}/api/driver-document`, {
        method: "POST",
        headers: {
          // Concourse's own key where one is set, and Dever's only as the
          // fallback the cutover arrangement relies on
          authorization: `Basic ${transferAuth(
            concourseKey() || DISPATCH_TRANSFER_API_KEY,
            DISPATCH_TRANSFER_REFERENCE,
          )}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          phone: profile.phone,
          kind,
          reference: typeof body.reference === "string" ? body.reference.trim().slice(0, 80) : "",
          expiresOn: typeof body.expiresOn === "string" ? body.expiresOn.trim() : "",
          fileName: typeof body.fileName === "string" ? body.fileName.slice(0, 120) : "document.jpg",
          fileMime: typeof body.fileMime === "string" ? body.fileMime : "image/jpeg",
          // Faz, 31 December: a licence is two pictures. Anything that is not
          // the word "back" is the front, so an older app keeps working.
          side: body.side === "back" ? "back" : "front",
          file,
        }),
      });

      const answer = await reply.json().catch(() => ({}));
      if (!reply.ok) {
        console.error("document upload refused", reply.status, answer);
        return json(reply.status === 413 ? 413 : 502, {
          error: typeof answer.message === "string" ? answer.message : "The office could not take that",
        });
      }

      return json(200, { success: true, kind, replaced: answer.replaced === true });
    }

    /*
     * --- Job alerts on the phone ---
     *
     * A chauffeur turns these on himself, from his own screen, with his own
     * tap. Nothing here subscribes anybody: the browser will not hand over a
     * subscription without the person agreeing to it, and it should not.
     *
     * The keys are the phone's, not ours. We store them so a message can be
     * sealed for that one handset, and we cannot read what we send any more
     * than Google can.
     */
    if (action === "push_key") {
      const key = pushPublicKey();
      return json(200, { key, available: key !== "" });
    }

    if (action === "push_on") {
      const endpoint = typeof body.endpoint === "string" ? body.endpoint.trim() : "";
      const p256dh = typeof body.p256dh === "string" ? body.p256dh.trim() : "";
      const auth = typeof body.auth === "string" ? body.auth.trim() : "";
      if (!endpoint.startsWith("https://") || !p256dh || !auth) {
        return json(400, { error: "That phone did not give a usable address" });
      }
      /*
       * On the endpoint, so a phone that re-registers replaces its own row
       * rather than adding another. It also moves the row to whoever is
       * signed in now, which is right: a handset passed from one chauffeur
       * to the next must stop ringing for the first one.
       */
      const { error } = await admin.from("push_subscriptions").upsert(
        {
          endpoint: endpoint.slice(0, 2000),
          user_id: user.id,
          p256dh: p256dh.slice(0, 200),
          auth: auth.slice(0, 100),
          device: typeof body.device === "string" ? body.device.slice(0, 200) : null,
        },
        { onConflict: "endpoint" },
      );
      if (error) {
        console.error("Could not keep the subscription", error.message);
        return json(500, { error: "That would not save. Try again." });
      }
      return json(200, { success: true });
    }

    if (action === "push_off") {
      const endpoint = typeof body.endpoint === "string" ? body.endpoint.trim() : "";
      if (!endpoint) return json(400, { error: "Nothing to turn off" });
      // His own only. The endpoint is a long unguessable string, but a row
      // keyed on it is still somebody's phone and not his to delete.
      const { error } = await admin
        .from("push_subscriptions")
        .delete()
        .eq("endpoint", endpoint)
        .eq("user_id", user.id);
      if (error) {
        console.error("Could not forget the subscription", error.message);
        return json(500, { error: "That would not save. Try again." });
      }
      return json(200, { success: true });
    }

    if (action === "push_test") {
      const told = await tellPhones(admin, user.id, {
        title: "Apexia VIP",
        body: "Job alerts are on. A new job will reach you like this.",
        url: "/driver",
        tag: "alerts-test",
      });
      if (told.off) return json(503, { error: "The office has not switched alerts on yet" });
      if (told.sent === 0) {
        return json(502, { error: "Your phone did not take it. Turn alerts off and on again." });
      }
      return json(200, { success: true, sent: told.sent });
    }

    // --- The chauffeur's day ---
    /*
     * Asked for with the standby note and then without it, the same way the
     * week ahead asks for the desk's jobs twice. A migration can land after
     * this function does, and naming a column that is not there fails the
     * whole select rather than leaving the column out. A shift with no note
     * on it beats no shift at all, which reads to a chauffeur as being
     * signed off and stops him working.
     */
    const openShift = async (): Promise<Record<string, unknown> | null> => {
      for (const columns of ["id, started_at, up_at, doing, doing_at", "id, started_at, up_at"]) {
        const got = await admin
          .from("driver_shifts")
          .select(columns)
          .eq("driver_id", user.id)
          .is("ended_at", null)
          .maybeSingle();
        if (!got.error) return (got.data ?? null) as Record<string, unknown> | null;
      }
      return null;
    };
    const open = await openShift();

    // Off duty there is no day to work, but there is a week to prepare for.
    // The diary is deliberately a separate key from jobs: splitJobs would make
    // the first entry the current job and isWorkable would then let a chauffeur
    // press En route on Saturday's airport run on a Monday. Keeping it apart
    // means the workable-job logic cannot see it at all, so the rule that the
    // shift clock is the timesheet survives untouched.
    if (!open) {
      const until = new Date(Date.now() + DIARY_AHEAD_DAYS * 86400 * 1000).toISOString();
      const diaryColumns =
        "reference, name, vehicle, collection_at, pickup, dropoff, via, journey_type, as_directed_hours, notes, children, child_seats, booster_seats, client_car, passengers, bags, corporate";
      const week = (whose: string) =>
        admin
          .from("bookings")
          .select(diaryColumns)
          .or(whose)
          .not("status", "in", '("Cancelled","Failed")')
          .not("collection_at", "is", null)
          .gte("collection_at", new Date().toISOString())
          .lte("collection_at", until)
          .order("collection_at");

      /*
       * A job belongs to a chauffeur the same two ways here as it does in the
       * day below: Dispatch named them, or the office allocated them at the
       * Concourse desk and Dispatch has not answered yet.
       *
       * Only the first of those was asked for, so work the desk had allocated
       * was invisible until the chauffeur signed on. Faz asked on 28 December
       * why jobs the office had put in were not on the app and whether he had
       * to sign on to see them. He did, and should not have to: the week
       * ahead is read the night before, off duty, which is the whole reason
       * it exists.
       *
       * Asked in order of how much it would like to know, like the day, since
       * desk_driver_id arrives with a migration that can land after this
       * function does and naming a column that is not there fails the whole
       * select. A week missing the desk's jobs beats an empty one.
       */
      let ahead: Record<string, unknown>[] | null = null;
      for (const whose of [
        `driver_id.eq.${user.id},and(driver_id.is.null,desk_driver_id.eq.${user.id})`,
        `driver_id.eq.${user.id}`,
      ]) {
        const got = await week(whose);
        if (!got.error) {
          ahead = got.data as unknown as Record<string, unknown>[];
          break;
        }
      }

      return json(200, {
        success: true,
        driver: { name: profile.full_name, phone: profile.phone },
        shift: null,
        jobs: [],
        diary: ahead ?? [],
        waypoints: [],
        offDuty: true,
      });
    }

    const myKey = phoneKey(profile.phone as string);
    const columns =
      "reference, name, vehicle, collection_at, travel_date, pickup, dropoff, via, stops, journey_type, as_directed_hours, notes, children, child_seats, booster_seats, client_car, passengers, bags, status, corporate, driver_id, driver_status, driver_status_at, job_report_sent_at";

    // 1. Pick up anything Dispatch has newly put in this chauffeur's name.
    //    Once seen it is written down, so the job survives a bad answer from
    //    Dispatch, or the office moving its time without telling us.
    const dispatchStatus = new Map<string, Record<string, unknown>>();
    if (myKey && DISPATCH_TRANSFER_REFERENCE && DISPATCH_FEEDS_APP) {
      const from = new Date(Date.now() - DISCOVER_BEHIND_HOURS * 3600 * 1000).toISOString();
      const to = new Date(Date.now() + DISCOVER_AHEAD_HOURS * 3600 * 1000).toISOString();
      // Only what this ask is for: jobs going spare, which is the whole point
      // of discovery, and this chauffeur's own, which is where the car and
      // the live status on their screen come from. Everybody else's jobs were
      // being asked about for no reason a minute at a time.
      const { data: candidates } = await admin
        .from("bookings")
        .select("reference, driver_id, status_checked_at")
        .not("reference", "is", null)
        .not("collection_at", "is", null)
        .gte("collection_at", from)
        .lte("collection_at", to)
        .not("status", "in", '("Cancelled","Failed")')
        .or(`driver_id.is.null,driver_id.eq.${user.id}`)
        .order("collection_at")
        .limit(MAX_ASKED);

      // One booking asked about too soon loses the answer for every other
      // booking in the same request, so the ones still inside their thirty
      // seconds are left out rather than taking the rest down with them
      const askedTooRecently = Date.now() - (DISPATCH_RECHECK_MS + RECHECK_MARGIN_MS);
      const askable = (candidates ?? []).filter((b) => {
        const last = b.status_checked_at ? Date.parse(b.status_checked_at as string) : NaN;
        return Number.isNaN(last) || last < askedTooRecently;
      });

      const refs = askable.map((b) => b.reference as string);
      if (refs.length > 0) {
        // Dispatch starts its clock on everything it is asked about, whatever
        // it then answers, so this is written before the answer is read. Not
        // writing it is what let this function trip the sweep up.
        await admin
          .from("bookings")
          .update({ status_checked_at: new Date().toISOString() })
          .in("reference", refs);
        const auth = transferAuth(DISPATCH_TRANSFER_API_KEY, DISPATCH_TRANSFER_REFERENCE);
        try {
          const res = await fetch(
            statusTransferUrl(DISPATCH_TRANSFER_REFERENCE),
            {
              method: "POST",
              headers: { "Content-Type": "application/json", Authorization: `Basic ${auth}` },
              body: JSON.stringify({ Bookings: refs.map((reference) => ({ Reference: reference })) }),
            }
          );
          if (res.ok) {
            const data = await res.json();
            const result = Array.isArray(data?.Result) ? data.Result[0] : data;
            const checkStatus = result?.CheckStatus ?? result?.TransferStatus ?? null;
            if (checkStatus === "Failed") {
              console.error("Dispatch refused the chauffeur status check:", result?.Message ?? null, JSON.stringify(refs));
            }
            for (const b of Array.isArray(result?.Bookings) ? result.Bookings : []) {
              if (b?.Reference) dispatchStatus.set(b.Reference, b);
            }
            // Everything Dispatch just named a chauffeur on, not only this
            // one's. The same answer serves every one of them and asking
            // again would only be refused for thirty seconds.
            await claimForChauffeurs([...dispatchStatus.values()] as DispatchAnswer[]);
          } else {
            console.error("Dispatch status HTTP", res.status, await res.text());
          }
        } catch (e) {
          // A bad answer from Dispatch costs us new jobs, never the ones the
          // chauffeur already has
          console.error("Dispatch lookup failed:", e);
        }
      }
    }

    // 2. The day itself comes from our own records, so nothing disappears
    const clearedSince = new Date(Date.now() - KEEP_CLEARED_HOURS * 3600 * 1000).toISOString();
    // The call on columns arrive with their migration, which lands after the
    // function does. Until then a chauffeur's day must still open.
    /**
     * The columns are assembled at run time, so the library cannot read them
     * and types each row as an error object. This is what a chauffeur's day
     * is filtered and built from.
     */
    interface DayRow {
      reference?: string | null;
      driver_status?: string | null;
      driver_status_at?: string | null;
      [column: string]: unknown;
    }
    // Today's work, not the whole history. Without this a job nobody ever
    // cleared stays on the screen for ever, and sorts above the real day.
    const dayFrom = new Date(Date.now() - DAY_BEHIND_HOURS * 3600 * 1000).toISOString();
    const day = (select: string, whose: string) =>
      admin
        .from("bookings")
        .select(select)
        .or(whose)
        .not("status", "in", '("Cancelled","Failed")')
        .gte("collection_at", dayFrom)
        .order("collection_at", { nullsFirst: false })
        .returns<DayRow[]>();

    /**
     * Dispatch's jobs for this chauffeur, and the desk's where Dispatch has
     * named nobody. The same rule as belongsTo, said in the database's words
     * because the day is a query rather than a check.
     */
    const withDesk =
      `driver_id.eq.${user.id},and(driver_id.is.null,desk_driver_id.eq.${user.id})`;
    const dispatchOnly = `driver_id.eq.${user.id}`;

    /*
     * Both the call on columns and the desk allocation arrive with migrations
     * that can land after this function does, and naming a column that is not
     * there fails the whole select. So the day is asked for in order of how
     * much it would like to know, and the first answer that comes back is the
     * one used: asking for less is better than a chauffeur opening an empty
     * screen on a morning they have work.
     */
    const full =
      `${columns}, called_on_2h_at, called_on_1h_at, chauffeur_ack_at, chauffeur_ack` +
      `, driver_response, driver_response_by, driver_response_note`;
    let assigned: DayRow[] | null = null;
    for (const [select, whose] of [
      [full, withDesk], [columns, withDesk], [full, dispatchOnly], [columns, dispatchOnly],
    ] as [string, string][]) {
      const got = await day(select, whose);
      if (!got.error) {
        assigned = got.data;
        break;
      }
    }

    const jobs = (assigned ?? [])
      .filter((b) => {
        // A job this chauffeur has turned down is gone from their screen, even
        // while Dispatch carries on naming them on it. Checked against who
        // answered rather than the booking alone, so a job the desk moves on
        // to somebody else still reaches that somebody else.
        if (b.driver_response === "declined" && b.driver_response_by === user.id) return false;
        // A finished job stays on screen for the rest of the shift, then goes
        if (!hasEnded(b.driver_status as string)) return true;
        return !!b.driver_status_at && b.driver_status_at > clearedSince;
      })
      .map((b) => {
        const live = dispatchStatus.get(b.reference as string);
        const vehicle = live?.Vehicle as { Description?: string; Registration?: string } | undefined;
        const driver = live?.Driver as { Name?: string; Mobile?: string } | undefined;
        return {
          ...b,
          dispatchStatus: live?.BookingStatus ?? null,
          vehicleDescription: vehicle?.Description ?? "",
          vehicleRegistration: vehicle?.Registration ?? "",
          driverName: driver?.Name ?? "",
        };
      });

    const myRefs = jobs.map((b) => b.reference as string);
    const { data: waypoints } = myRefs.length
      ? await admin
          .from("booking_waypoints")
          .select("id, booking_reference, kind, place, note, recorded_at, lat, lng")
          .in("booking_reference", myRefs)
          .order("recorded_at")
      : { data: [] as Record<string, unknown>[] };

    return json(200, {
      success: true,
      driver: { name: profile.full_name, phone: profile.phone },
      shift: open,
      jobs,
      waypoints: waypoints ?? [],
    });
  } catch (error) {
    console.error("driver function error:", error);
    return json(500, { error: "Something went wrong. Please try again." });
  }
});
