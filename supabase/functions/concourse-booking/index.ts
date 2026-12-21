import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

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
  name?: unknown;
  phone?: unknown;
  email?: unknown;
  travelDate?: unknown;
  collectionAt?: unknown;
  vehicle?: unknown;
  passengers?: unknown;
  bags?: unknown;
  notes?: unknown;
  journeyType?: unknown;
  asDirectedHours?: unknown;
  pickup?: unknown;
  dropoff?: unknown;
  via?: unknown;
  corporate?: unknown;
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

  const written: string[] = [];
  const refused: { reference: string; why: string }[] = [];

  for (const one of sent) {
    const reference = text(one.reference, 64);
    if (!reference) {
      refused.push({ reference: "", why: "No reference" });
      continue;
    }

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
      notes: text(one.notes, 2000) || null,
      pickup: place(one.pickup),
      dropoff: place(one.dropoff),
      via: Array.isArray(one.via)
        ? (one.via as unknown[]).map(place).filter(Boolean)
        : null,
      corporate: text(one.corporate, 40) || null,
      status: "Confirmed",
    };

    /**
     * On the reference, so the desk amending a journey moves the one row
     * rather than leaving a stale copy beside it. driver_id is never written
     * here: who is driving is still Dispatch's answer, and overwriting it
     * would take a job off a chauffeur who already has it.
     */
    const { error } = await admin
      .from("bookings")
      .upsert(row, { onConflict: "reference" });
    if (error) {
      console.error("Could not write the desk booking", reference, error.message);
      refused.push({ reference, why: error.message });
    } else {
      written.push(reference);
    }
  }

  return json(refused.length > 0 ? 207 : 200, {
    success: refused.length === 0,
    written,
    refused,
  });
});
