/**
 * Putting a job on a chauffeur's phone when he is not looking at it.
 *
 * Until now a job arrived silently: the desk allocated it, the row landed
 * here, and the chauffeur found out the next time he happened to open the
 * app. Zed said it plainly on 31 December, that he only sees a job once he
 * opens it, and Faz asked whether a chauffeur gets an alert or has to keep
 * checking. This is the alert.
 *
 * Written out rather than taken from a package because the whole of it is
 * two published standards and neither is long: RFC 8291 for the encryption
 * and RFC 8292 for proving who the message is from. A push service refuses
 * anything it cannot read, so there is no halfway working here, and the one
 * published worked example is held against this code in the tests. Nothing
 * in this file touches Deno, so those tests can run it directly.
 *
 * The message itself is encrypted end to end. Google and Apple carry it and
 * cannot read it: a passenger's name on a notification is a name the push
 * service never sees.
 */

/** A subscription in the shape a browser hands it over. */
export interface Subscription {
  endpoint: string;
  /** The phone's own public key, uncompressed P-256, base64url. */
  p256dh: string;
  /** The phone's shared secret, 16 bytes, base64url. */
  auth: string;
}

/** Our half of the arrangement: who we are and how we sign. */
export interface VapidKeys {
  /** Uncompressed P-256 point, base64url. Public by design. */
  publicKey: string;
  /** The private scalar, 32 bytes, base64url. */
  privateKey: string;
  /** mailto: or https: address a push service can complain to. */
  subject: string;
}

/** What a chauffeur actually sees. Kept small: this crosses a mobile network. */
export interface PushMessage {
  title: string;
  body: string;
  /** Where tapping it lands him. */
  url?: string;
  /**
   * Replaces an earlier notice with the same tag rather than stacking.
   *
   * A job amended four times should be one line on the lock screen saying
   * where it stands, not four saying where it stood.
   */
  tag?: string;
}

export const fromB64url = (value: string): Uint8Array => {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(padded + "=".repeat((4 - (padded.length % 4)) % 4));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
};

export const toB64url = (bytes: Uint8Array): string => {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

const utf8 = (text: string) => new TextEncoder().encode(text);

const join = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
};

/**
 * HKDF, which is every key derivation in both standards.
 *
 * RFC 8291 writes it out as two HMACs and RFC 8188 as two more. They are the
 * same operation with different salts, so it is one function here.
 */
const hkdf = async (
  salt: Uint8Array,
  ikm: Uint8Array,
  info: Uint8Array,
  length: number,
): Promise<Uint8Array> => {
  const key = await crypto.subtle.importKey("raw", ikm as BufferSource, "HKDF", false, [
    "deriveBits",
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: salt as BufferSource, info: info as BufferSource },
    key,
    length * 8,
  );
  return new Uint8Array(bits);
};

/**
 * A private P-256 key from the raw scalar plus the matching public point.
 *
 * Web Crypto will not take a bare scalar, and the point it wants alongside is
 * one we always have: the public key is published with it.
 */
const privateKeyFrom = (
  scalar: string,
  point: Uint8Array,
  algorithm: "ECDH" | "ECDSA",
  usage: KeyUsage,
) =>
  crypto.subtle.importKey(
    "jwk",
    {
      kty: "EC",
      crv: "P-256",
      d: scalar,
      x: toB64url(point.slice(1, 33)),
      y: toB64url(point.slice(33, 65)),
      ext: true,
    },
    { name: algorithm, namedCurve: "P-256" },
    false,
    [usage],
  );

/**
 * The encrypted body of a push message, per RFC 8291.
 *
 * `fixed` exists so the worked example in the standard can be reproduced
 * exactly. Nothing in the app passes it: a real message gets a fresh key pair
 * and a fresh salt, which is the whole point of them.
 */
export const encryptPayload = async (
  plaintext: Uint8Array,
  uaPublic: Uint8Array,
  authSecret: Uint8Array,
  fixed?: { salt: Uint8Array; asPublic: Uint8Array; asPrivate: string },
): Promise<Uint8Array> => {
  let asPublic: Uint8Array;
  let derive: CryptoKey;
  if (fixed) {
    asPublic = fixed.asPublic;
    derive = await privateKeyFrom(fixed.asPrivate, fixed.asPublic, "ECDH", "deriveBits");
  } else {
    const pair = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
      "deriveBits",
    ])) as CryptoKeyPair;
    asPublic = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
    derive = pair.privateKey;
  }
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));

  const theirs = await crypto.subtle.importKey(
    "raw",
    uaPublic as BufferSource,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits({ name: "ECDH", public: theirs }, derive, 256),
  );

  // RFC 8291 section 3.4: the two public keys go into the derivation, so a
  // message encrypted for one phone cannot be replayed at another
  const keyInfo = join(utf8("WebPush: info"), new Uint8Array([0]), uaPublic, asPublic);
  const ikm = await hkdf(authSecret, shared, keyInfo, 32);

  const cek = await hkdf(salt, ikm, utf8("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, utf8("Content-Encoding: nonce\0"), 12);

  const aes = await crypto.subtle.importKey("raw", cek as BufferSource, "AES-GCM", false, [
    "encrypt",
  ]);
  const sealed = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: nonce as BufferSource, tagLength: 128 },
      aes,
      // 0x02 marks the last record. There is only ever one: a notification
      // that needed splitting across records would be far too long to read
      join(plaintext, new Uint8Array([2])) as BufferSource,
    ),
  );

  // Record size 4096, then the length of the key and the key itself
  const header = new Uint8Array(21);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096);
  header[20] = asPublic.length;
  return join(header, asPublic, sealed);
};

/**
 * The Authorization header, per RFC 8292.
 *
 * It is a JWT saying which push service the message is for and who sent it,
 * signed with our private key. Twelve hours is well inside the standard's
 * twenty four hour ceiling and leaves room for a phone's clock to be wrong.
 */
export const vapidAuthorization = async (
  endpoint: string,
  keys: VapidKeys,
  now = Date.now(),
): Promise<string> => {
  const claim = {
    aud: new URL(endpoint).origin,
    exp: Math.floor(now / 1000) + 12 * 60 * 60,
    sub: keys.subject,
  };
  const signed =
    `${toB64url(utf8(JSON.stringify({ typ: "JWT", alg: "ES256" })))}.` +
    `${toB64url(utf8(JSON.stringify(claim)))}`;
  const key = await privateKeyFrom(
    keys.privateKey,
    fromB64url(keys.publicKey),
    "ECDSA",
    "sign",
  );
  const signature = new Uint8Array(
    await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, utf8(signed) as BufferSource),
  );
  return `vapid t=${signed}.${toB64url(signature)}, k=${keys.publicKey}`;
};

export interface PushResult {
  ok: boolean;
  status: number;
  /**
   * The phone has thrown the subscription away.
   *
   * An app deleted, notifications turned off, or a browser that cleared its
   * storage. The row has to go with it, or every later job spends eight
   * seconds posting to a dead address before the next one is tried.
   */
  gone: boolean;
  why?: string;
}

/** Hand one message to one phone's push service. */
export const sendPush = async (
  subscription: Subscription,
  message: PushMessage,
  keys: VapidKeys,
): Promise<PushResult> => {
  try {
    const body = await encryptPayload(
      utf8(JSON.stringify(message)),
      fromB64url(subscription.p256dh),
      fromB64url(subscription.auth),
    );
    const reply = await fetch(subscription.endpoint, {
      method: "POST",
      headers: {
        Authorization: await vapidAuthorization(subscription.endpoint, keys),
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        // Four hours. A job he never read is still worth telling him about
        // when the phone comes back on; a day old one is noise
        TTL: "14400",
        // Work, not marketing: Android is allowed to wake the phone for it
        Urgency: "high",
      },
      body: body as BodyInit,
      signal: AbortSignal.timeout(8000),
    });
    if (reply.ok) return { ok: true, status: reply.status, gone: false };
    const why = await reply.text().catch(() => "");
    return {
      ok: false,
      status: reply.status,
      gone: reply.status === 404 || reply.status === 410,
      why: why.slice(0, 200),
    };
  } catch (e) {
    return { ok: false, status: 0, gone: false, why: String(e).slice(0, 200) };
  }
};
