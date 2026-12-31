/**
 * Reaching the phones one person has, and keeping that list honest.
 *
 * The encryption lives in push.ts and knows nothing about us. This is the
 * part that knows where the subscriptions are kept, which of them have died,
 * and that a chauffeur with the app on two phones should be told on both.
 */
import { sendPush, type PushMessage, type Subscription, type VapidKeys } from "./push.ts";

/**
 * Our signing keys.
 *
 * The public half is published with every message and is in no way a secret;
 * the private half is a Supabase secret and never leaves this runtime. With
 * neither set the app simply has no alerts, which is where it stood before,
 * so nothing breaks while the keys are being put in.
 */
const vapid = (): VapidKeys | null => {
  const publicKey = (Deno.env.get("VAPID_PUBLIC_KEY") ?? "").trim();
  const privateKey = (Deno.env.get("VAPID_PRIVATE_KEY") ?? "").trim();
  if (!publicKey || !privateKey) return null;
  return {
    publicKey,
    privateKey,
    // Where a push service writes if it has a complaint about us
    subject: (Deno.env.get("VAPID_SUBJECT") ?? "").trim() || "mailto:office@apexiavip.com",
  };
};

/** The key a browser needs before it can subscribe. Safe to hand out. */
export const pushPublicKey = (): string => vapid()?.publicKey ?? "";

export interface Told {
  sent: number;
  failed: number;
  /** No keys configured, so nothing was even attempted. */
  off: boolean;
}

/**
 * Tell every phone one person has.
 *
 * Sent at once rather than one after another: a chauffeur with three devices
 * should not wait three timeouts for the desk's save to come back.
 *
 * A subscription the push service says is gone is deleted here and then. Left
 * in, it costs every later job a timeout, and the row is worthless: a phone
 * only ever comes back with a new endpoint, never the old one.
 */
export const tellPhones = async (
  // deno-lint-ignore no-explicit-any
  admin: any,
  userId: string,
  message: PushMessage,
): Promise<Told> => {
  const keys = vapid();
  if (!keys) return { sent: 0, failed: 0, off: true };
  if (!userId) return { sent: 0, failed: 0, off: false };

  const { data, error } = await admin
    .from("push_subscriptions")
    .select("endpoint, p256dh, auth")
    .eq("user_id", userId);
  if (error) {
    console.error("Could not read the phones for", userId, error.message);
    return { sent: 0, failed: 0, off: false };
  }
  const phones = (data ?? []) as Subscription[];
  if (phones.length === 0) return { sent: 0, failed: 0, off: false };

  const results = await Promise.all(
    phones.map(async (phone) => ({ phone, result: await sendPush(phone, message, keys) })),
  );

  const dead = results.filter((r) => r.result.gone).map((r) => r.phone.endpoint);
  if (dead.length > 0) {
    await admin.from("push_subscriptions").delete().in("endpoint", dead);
    console.log("Dropped", dead.length, "dead subscription(s) for", userId);
  }

  const live = results.filter((r) => r.result.ok).map((r) => r.phone.endpoint);
  if (live.length > 0) {
    await admin
      .from("push_subscriptions")
      .update({ last_used_at: new Date().toISOString() })
      .in("endpoint", live);
  }

  for (const r of results) {
    if (!r.result.ok && !r.result.gone) {
      console.error("Push refused", r.result.status, r.result.why);
    }
  }

  return { sent: live.length, failed: results.length - live.length, off: false };
};
