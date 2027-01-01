import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { phoneKey } from "../_shared/chauffeurMatch.ts";
import { tellPhones } from "../_shared/tellPhone.ts";
import { ukWhen } from "../_shared/notify.ts";

/**
 * The desk's own bookings, so a chauffeur can see them.
 *
 * Concourse is the office's booking system and it keeps its journeys in its
 * own database. The chauffeur app does not read that database and is not
 * going to: a chauffeur's day is built from rows in `bookings` here, and jobs
 * are found by asking Dispatch about references that already have a row.
 * A journey taken at the Concourse desk had no row, so it reached Dispatch,
 * the office could allocate a car to it, and the chauffeur's phone still
 * showed nothing. That is the one thing standing between the office and
 * turning Dispatch off.
 *
 * So Concourse posts its journeys here and this writes the row. Nothing else.
 * It does not allocate, it does not talk to Dispatch, and it does not notify
 * anybody: the existing discovery picks the reference up on the next ask,
 * matches whoever Dispatch has named, and the job appears. That is why this
 * is a small function and not a second booking pipeline.
 *
 * Signed in with a key of our own rather than Supabase's service role, so
 * Concourse never holds a credential that could read the whole database. The
 * service role stays in here, where Supabase puts it.
 */

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

/**
 * Same length whatever is wrong with it, so the answer cannot be used to feel
 * out the key a character at a time.
 */
const sameKey = (given: string, wanted: string) => {
  if (given.length !== wanted.length) return false;
  let differences = 0;
  for (let i = 0; i < given.length; i++) {
    differences |= given.charCodeAt(i) ^ wanted.charCodeAt(i);
  }
  return differences === 0;
};

/** What Concourse sends for one journey. Everything else is ours to decide. */
interface Incoming {
  reference?: unknown;
  cancelled?: unknown;
  allocationOnly?: unknown;
  name?: unknown;
  phone?: unknown;
  email?: unknown;
  memberEmail?: unknown;
  travelDate?: unknown;
  collectionAt?: unknown;
  vehicle?: unknown;
  passengers?: unknown;
  bags?: unknown;
  childSeats?: unknown;
  boosterSeats?: unknown;
  notes?: unknown;
  journeyType?: unknown;
  asDirectedHours?: unknown;
  pickup?: unknown;
  dropoff?: unknown;
  via?: unknown;
  corporate?: unknown;
  driverMobile?: unknown;
  driverName?: unknown;
}

const text = (v: unknown, max = 500) =>
  typeof v === "string" ? v.trim().slice(0, max) : "";

const count = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.trunc(v) : null);

/** One address in the shape the chauffeur app already renders. */
const place = (v: unknown) => {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const line1 = text(o.line1, 240);
  const postcode = text(o.postcode, 16);
  if (!line1 && !postcode) return null;
  return { line1, town: "", postcode };
};

/** Where a job starts, short enough for a lock screen. */
const whereFrom = (spot: ReturnType<typeof place>) =>
  spot ? spot.postcode || spot.line1 : "";

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const key = Deno.env.get("CONCOURSE_API_KEY") ?? "";
  if (!key) {
    console.error("CONCOURSE_API_KEY is not set, so no desk booking can be accepted");
    return json(503, { success: false, error: "Not configured" });
  }
  const given = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!sameKey(given, key)) return json(401, { success: false, error: "Not permitted" });

  let body: { bookings?: unknown };
  try {
    body = await req.json();
  } catch {
    return json(400, { success: false, error: "Unreadable body" });
  }

  const sent = Array.isArray(body?.bookings) ? (body.bookings as Incoming[]) : [];
  if (sent.length === 0) return json(400, { success: false, error: "No bookings given" });
  if (sent.length > 50) return json(400, { success: false, error: "Too many bookings at once" });

  const admin = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
  );

  /**
   * Which of our chauffeur accounts a number belongs to.
   *
   * The same rule Dispatch's own allocations are matched by, from
   * _shared/chauffeurMatch.ts, because a chauffeur must not be a different
   * person depending on which system named them. Read once however many
   * bookings are in the request, and not at all when none of them names
   * anybody.
   *
   * A number on two profiles is somebody's typing mistake, and guessing
   * between them would put a passenger in front of the wrong car, so neither
   * is used.
   */
  let chauffeursByNumber: Map<string, { id: string; name: string | null }> | null = null;
  const chauffeurFor = async (mobile: string) => {
    const key = phoneKey(mobile);
    if (!key) return null;
    if (chauffeursByNumber === null) {
      chauffeursByNumber = new Map();
      const shared = new Set<string>();
      const { data } = await admin
        .from("profiles")
        .select("id, full_name, phone")
        .eq("is_driver", true);
      for (const person of (data ?? []) as { id: string; full_name: string | null; phone: string | null }[]) {
        const k = phoneKey(person.phone);
        if (!k) continue;
        if (chauffeursByNumber.has(k)) shared.add(k);
        chauffeursByNumber.set(k, { id: person.id, name: person.full_name });
      }
      for (const k of shared) chauffeursByNumber.delete(k);
    }
    return chauffeursByNumber.get(key) ?? null;
  };

  /**
   * Which member account a journey belongs to, by their login email.
   *
   * Iman, 31 December: a client's assistant books for the chairman and his
   * guests, and the journeys the office keys in at the desk instead were
   * invisible to her. A member sees only the rows their own account owns, so
   * a booking that arrives owning nobody is seen by nobody.
   *
   * Matched on email and never on telephone number. A desk booking carries
   * the passenger's number, which for a guest of the chairman's is not the
   * person who should be watching the car, and putting one client's journey
   * in another client's app is far worse than the fault being fixed. An email
   * is the member's own login and nobody else's.
   *
   * Read once per request however many bookings are in it, and not at all
   * when none of them names a member.
   */
  let membersByEmail: Map<string, string> | null = null;
  const memberFor = async (email: string): Promise<string | null> => {
    const key = email.trim().toLowerCase();
    if (!key || !key.includes("@")) return null;
    if (membersByEmail === null) {
      membersByEmail = new Map();
      const shared = new Set<string>();
      const { data, error } = await admin
        .from("profiles")
        .select("id, email, is_driver");
      if (error) {
        // Never fail the booking over this. A journey that reaches the
        // chauffeur but not the member's screen is a nuisance; one that
        // reaches nobody is a car that does not turn up.
        console.error("Could not read the member list", error.message);
        return null;
      }
      for (const person of (data ?? []) as { id: string; email: string | null; is_driver: boolean | null }[]) {
        // A chauffeur is not a member. Their own app is the driving one, and
        // giving them a passenger's view of a job they are on is not this.
        if (person.is_driver) continue;
        const k = (person.email ?? "").trim().toLowerCase();
        if (!k) continue;
        if (membersByEmail.has(k)) shared.add(k);
        membersByEmail.set(k, person.id);
      }
      // One address on two accounts is somebody's duplicate, and guessing
      // between them shows a journey to the wrong person. Neither is used.
      for (const k of shared) {
        console.error("Two accounts share an email, so neither is matched:", k);
        membersByEmail.delete(k);
      }
    }
    return membersByEmail.get(key) ?? null;
  };

  const written: string[] = [];
  const refused: { reference: string; why: string }[] = [];
  /**
   * Named by the desk, and not reachable from here.
   *
   * Said back rather than only logged, because this is the quiet failure in
   * the whole arrangement: the office sees a chauffeur's name against a job,
   * the chauffeur's phone shows nothing, and nobody finds out until the car
   * does not arrive. Concourse can put it in front of the person who typed it.
   */
  const unreachable: { reference: string; name: string }[] = [];
  /**
   * A member named on a booking that no account answers to.
   *
   * The same quiet failure as an unreachable chauffeur, one screen along: the
   * office types an address, the journey saves, and the client still cannot
   * see it. Said back so the desk finds out at the moment it can fix it.
   */
  const unknownMembers: { reference: string; email: string }[] = [];

  /**
   * Who the desk has put on it, kept apart from driver_id.
   *
   * driver_id is Dispatch's answer and is never touched here. This is the
   * desk's, and a chauffeur's day is Dispatch's jobs plus the desk's jobs
   * that Dispatch has said nothing about. So the two can allocate at once
   * without fighting, Dispatch wins while the office still works it, and
   * the day Dispatch is switched off this simply stands on its own.
   *
   * The name is kept whether or not the number is recognised, because a
   * chauffeur the platform has no account for is still who the office sent
   * and the office should be able to see that on the job.
   */
  /**
   * Put the job on his phone.
   *
   * Until this existed a job allocated at the desk arrived in silence and was
   * found whenever he next opened the app. Zed said so on 31 December and Faz
   * asked the same morning whether a chauffeur gets told or has to keep
   * looking, which is this.
   *
   * The passenger's name is deliberately left out. A notification shows on a
   * locked phone, face up on a dashboard, and the people we carry are not
   * names to be read over a shoulder. The reference, the time and the
   * postcode are enough to know whether to open the app, and the app itself
   * is behind his sign-in.
   */
  const alerted: string[] = [];
  const alertChauffeur = async (
    userId: string | null,
    kind: "new" | "changed" | "off",
    reference: string,
    collectionAt: string | null,
    from: string,
  ) => {
    if (!userId) return;
    const when = ukWhen(collectionAt);
    const where = from ? ` from ${from}` : "";
    const message =
      kind === "new"
        ? {
            title: `New job, ${when}`,
            body: `${reference}${where}. Open the app to accept it.`,
          }
        : kind === "changed"
          ? {
              title: `Job changed, ${when}`,
              body: `${reference}${where}. Check the new details.`,
            }
          : {
              title: `Job called off, ${when}`,
              body: `${reference}${where} is off. Nothing to do.`,
            };
    // On the reference, so a job moved three times is one line on his lock
    // screen saying where it stands, not three saying where it stood
    const told = await tellPhones(admin, userId, { ...message, url: "/driver", tag: reference });
    if (told.sent > 0) alerted.push(reference);
  };

  const allocationFor = async (one: Incoming, reference: string) => {
    const named = text(one.driverMobile, 40);
    const mine = named ? await chauffeurFor(named) : null;
    if (named && !mine) {
      const who = text(one.driverName, 120);
      console.error("Desk named a chauffeur this platform cannot reach", reference, who);
      unreachable.push({ reference, name: who || named });
    }
    return {
      desk_driver_id: mine?.id ?? null,
      desk_driver_name: text(one.driverName, 120) || mine?.name || null,
      // Whoever had this job before has had their answer overtaken. Leaving a
      // decline on it would hide the job from the next chauffeur's screen,
      // including from the same one if the desk sends it back to them, which
      // is a job that exists everywhere except where it has to be read.
      driver_response: null,
      driver_response_at: null,
      driver_response_note: null,
      driver_response_by: null,
    };
  };

  for (const one of sent) {
    const reference = text(one.reference, 64);
    if (!reference) {
      refused.push({ reference: "", why: "No reference" });
      continue;
    }

    /*
     * What this job looked like a moment ago.
     *
     * Read before the write and used only to decide whether a phone should
     * ring: a chauffeur who already has this job and still has it wants to
     * hear about a changed time, not to be told again that it is his. One
     * indexed read per booking, and the desk sends a handful at a time.
     */
    const { data: before } = await admin
      .from("bookings")
      .select("desk_driver_id, collection_at, pickup")
      .eq("reference", reference)
      .maybeSingle();
    const wasWith = (before?.desk_driver_id as string | null) ?? null;
    const wasAt = (before?.collection_at as string | null) ?? null;
    const wasFrom = whereFrom(place(before?.pickup));

    /**
     * A stand down is a status, not a deletion. The chauffeur app leaves a
     * cancelled job out of the day, and the row has to stay so that the same
     * reference coming back is the same journey rather than a second one.
     */
    if (one.cancelled === true) {
      const { error } = await admin
        .from("bookings")
        .update({ status: "Cancelled" })
        .eq("reference", reference);
      if (error) {
        console.error("Could not stand down", reference, error.message);
        refused.push({ reference, why: error.message });
      } else {
        written.push(reference);
        // The one alert nobody should have to open the app to find
        await alertChauffeur(wasWith, "off", reference, wasAt, wasFrom);
      }
      continue;
    }

    /**
     * Only who is driving changed.
     *
     * The office allocates a chauffeur long after the journey was taken, and
     * at that moment the journey itself has not changed: re-sending the whole
     * row would overwrite a member's own booking with the desk's plainer copy
     * of it, turning the car they chose into a class name and a chauffeur only
     * hire into an ordinary one. So an allocation moves the two desk columns
     * and touches nothing else.
     *
     * A reference the platform has never heard of is said back rather than
     * passed over. A silent nothing here is a chauffeur who was allocated and
     * whose phone stays empty, which is the whole failure this link exists to
     * prevent.
     */
    if (one.allocationOnly === true) {
      const moving = await allocationFor(one, reference);
      const { data, error } = await admin
        .from("bookings")
        .update(moving)
        .eq("reference", reference)
        .select("reference");
      if (error) {
        console.error("Could not record the desk allocation", reference, error.message);
        refused.push({ reference, why: error.message });
      } else if ((data ?? []).length === 0) {
        console.error("Allocated a chauffeur to a journey the platform does not hold", reference);
        refused.push({ reference, why: "No such journey on the platform" });
      } else {
        written.push(reference);
        // Somebody new is on it, so somebody new needs telling
        if (moving.desk_driver_id && moving.desk_driver_id !== wasWith) {
          await alertChauffeur(moving.desk_driver_id, "new", reference, wasAt, wasFrom);
        }
      }
      continue;
    }

    const collectionAt = text(one.collectionAt, 40);
    if (!collectionAt || Number.isNaN(Date.parse(collectionAt))) {
      refused.push({ reference, why: "No collection time" });
      continue;
    }

    /**
     * Every column the table insists on is given a value here, because a row
     * that will not insert is a chauffeur who never sees the job. A desk
     * booking often has no email and that is not a reason to refuse it, so
     * the empty string stands for one rather than the insert failing.
     */
    const row = {
      reference,
      name: text(one.name, 200) || "Passenger",
      phone: text(one.phone, 40),
      email: text(one.email, 200),
      travel_date: text(one.travelDate, 40),
      collection_at: new Date(collectionAt).toISOString(),
      // Never a car class nobody picked. "Apexia car" says only that it is
      // one of ours, which is true, where "S-Class" would be a guess a
      // chauffeur would read as a decision.
      vehicle: text(one.vehicle, 80) || "Apexia car",
      journey_type: text(one.journeyType, 40) || "destination",
      as_directed_hours: count(one.asDirectedHours),
      passengers: count(one.passengers),
      bags: count(one.bags),
      // A seat has to be fitted before the car leaves, so it travels with the
      // job rather than sitting in the note the desk used to type it into.
      child_seats: count(one.childSeats),
      booster_seats: count(one.boosterSeats),
      notes: text(one.notes, 2000) || null,
      pickup: place(one.pickup),
      dropoff: place(one.dropoff),
      via: Array.isArray(one.via)
        ? (one.via as unknown[]).map(place).filter(Boolean)
        : null,
      status: "Confirmed",
      /*
       * The club desk, only when the desk sending this has one to give.
       *
       * Written as an absent key rather than a null, because this is an
       * upsert: a job the club typed into its own day sheet carries a desk
       * already, and a later copy of the same journey arriving from the
       * office with nothing to say about it would otherwise quietly clear
       * the tag and take the job off the screen they are watching.
       */
      ...(text(one.corporate, 40) ? { corporate: text(one.corporate, 40) } : {}),
    };

    const allocation = await allocationFor(one, reference);

    /*
     * Whose app shows this journey.
     *
     * Absent unless the desk named somebody, and deliberately so: this is an
     * upsert, and writing a null over a row the member created themselves
     * would take their own booking off their own screen. An address that
     * matches nobody is reported rather than guessed at.
     */
    const namedMember = text(one.memberEmail, 200);
    let owner: Record<string, string> = {};
    if (namedMember) {
      const found = await memberFor(namedMember);
      if (found) owner = { user_id: found };
      else unknownMembers.push({ reference, email: namedMember });
    }

    /**
     * On the reference, so the desk amending a journey moves the one row
     * rather than leaving a stale copy beside it. driver_id is never written
     * here: who is driving is still Dispatch's answer, and overwriting it
     * would take a job off a chauffeur who already has it.
     */
    /*
     * The allocation columns arrive with their migration, which can land
     * after this function does. Naming a column that is not there fails the
     * whole write, which would take the booking down with it, so the journey
     * goes either way and only the allocation waits.
     */
    let error = (await admin.from("bookings").upsert({ ...row, ...owner, ...allocation }, { onConflict: "reference" })).error;
    if (error) {
      const retry = await admin.from("bookings").upsert({ ...row, ...owner }, { onConflict: "reference" });
      if (!retry.error) {
        console.error("Wrote the booking without the desk allocation", reference, error.message);
        error = null;
      }
    }
    if (error) {
      console.error("Could not write the desk booking", reference, error.message);
      refused.push({ reference, why: error.message });
    } else {
      written.push(reference);
      /*
       * Two different things worth a phone ringing, and they are not the same
       * thing. A job landing on somebody for the first time is new work. The
       * same job staying with him at a different time is an amendment, and a
       * chauffeur who reads "new job" and recognises the reference will stop
       * reading. So the wording follows which it is.
       */
      const now = allocation.desk_driver_id;
      if (now && now !== wasWith) {
        await alertChauffeur(now, "new", reference, row.collection_at, whereFrom(row.pickup));
      } else if (now && wasAt && wasAt !== row.collection_at) {
        await alertChauffeur(now, "changed", reference, row.collection_at, whereFrom(row.pickup));
      }
    }
  }

  return json(refused.length > 0 ? 207 : 200, {
    success: refused.length === 0,
    written,
    refused,
    unreachable,
    unknownMembers,
    // So the desk can see a phone was actually reached, not just that the
    // journey saved. The quiet failure this whole link exists to prevent.
    alerted,
  });
});
