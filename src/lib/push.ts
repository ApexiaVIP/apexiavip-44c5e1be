/**
 * Turning job alerts on for this phone, and off again.
 *
 * The browser will not hand over a subscription without the person agreeing
 * to it, and the agreement has to come from a tap they made. So none of this
 * runs on load: it runs when a chauffeur presses the button.
 */

/** The browser can do this at all. */
export const pushSupported = (): boolean =>
  typeof navigator !== "undefined" &&
  "serviceWorker" in navigator &&
  typeof window !== "undefined" &&
  "PushManager" in window &&
  "Notification" in window;

export type PushState =
  /** This browser has no push at all. An iPhone app built before we added it. */
  | "unsupported"
  /** Asked once and refused. Only the phone's own settings can undo that. */
  | "blocked"
  /** Can be turned on. */
  | "off"
  /** On, for this phone. */
  | "on";

/** What a browser hands over, in the shape the office keeps it. */
export interface PhoneAddress {
  endpoint: string;
  p256dh: string;
  auth: string;
  device: string;
}

const key = (value: string): Uint8Array => {
  const padded = (value + "=".repeat((4 - (value.length % 4)) % 4))
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
};

const worker = async (): Promise<ServiceWorkerRegistration | null> => {
  if (!pushSupported()) return null;
  // Whatever is already registered. The app registers its own worker on load,
  // so waiting on ready is waiting for that rather than racing it
  try {
    return await navigator.serviceWorker.ready;
  } catch {
    return null;
  }
};

export const pushState = async (): Promise<PushState> => {
  if (!pushSupported()) return "unsupported";
  if (Notification.permission === "denied") return "blocked";
  const reg = await worker();
  if (!reg) return "unsupported";
  const existing = await reg.pushManager.getSubscription();
  if (existing) return "on";
  return "off";
};

/** The address of this phone, if it is already subscribed. */
export const currentAddress = async (): Promise<string | null> => {
  const reg = await worker();
  if (!reg) return null;
  const existing = await reg.pushManager.getSubscription();
  return existing?.endpoint ?? null;
};

/**
 * Ask for permission and subscribe.
 *
 * Throws with something a chauffeur can read, because the only place this is
 * called from is a button on his screen.
 */
export const turnOnPush = async (publicKey: string): Promise<PhoneAddress> => {
  if (!pushSupported()) throw new Error("This phone cannot do alerts");
  if (!publicKey) throw new Error("The office has not switched alerts on yet");

  const allowed = await Notification.requestPermission();
  if (allowed !== "granted") {
    throw new Error(
      allowed === "denied"
        ? "Alerts are blocked. Turn notifications on for Apexia VIP in your phone settings."
        : "Alerts were not turned on",
    );
  }

  const reg = await worker();
  if (!reg) throw new Error("This phone cannot do alerts");

  /*
   * Reuse what is already there where possible. Unsubscribing and resubscribing
   * issues a new endpoint, which leaves the office holding an address that no
   * longer rings while believing it does.
   */
  const subscription =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({
      // Every message is signed, and the browser insists on it. Without this
      // the subscription would accept a push from anybody who learned the
      // endpoint
      userVisibleOnly: true,
      applicationServerKey: key(publicKey) as BufferSource,
    }));

  const json = subscription.toJSON();
  const keys = json.keys ?? {};
  if (!json.endpoint || !keys.p256dh || !keys.auth) {
    throw new Error("This phone gave an address the office cannot use");
  }
  return {
    endpoint: json.endpoint,
    p256dh: keys.p256dh,
    auth: keys.auth,
    // So the office can tell one of his phones from another
    device: (navigator.userAgent || "").slice(0, 200),
  };
};

/** Stop this phone. Returns the address that was dropped, so it can be forgotten. */
export const turnOffPush = async (): Promise<string | null> => {
  const reg = await worker();
  if (!reg) return null;
  const existing = await reg.pushManager.getSubscription();
  if (!existing) return null;
  const endpoint = existing.endpoint;
  await existing.unsubscribe();
  return endpoint;
};
