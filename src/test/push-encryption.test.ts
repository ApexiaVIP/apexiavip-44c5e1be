// @vitest-environment node
/**
 * The push encryption, held against the standard that defines it.
 *
 * A push service refuses anything it cannot decrypt, and it refuses it with a
 * flat 400 that says nothing about which byte is wrong. There is no debugging
 * this from the outside, so it is checked from the inside: RFC 8291 publishes
 * one fully worked example, keys, salt and expected output, and the code has
 * to reproduce it exactly or it is wrong.
 *
 * The shape checks beside it are the parts a wrong implementation gets wrong
 * silently: a header the wrong length, a salt that never changes, a signature
 * that does not verify.
 */
import { describe, it, expect } from "vitest";
import {
  encryptPayload,
  fromB64url,
  toB64url,
  vapidAuthorization,
} from "../../supabase/functions/_shared/push.ts";

/** RFC 8291 section 5, with the intermediate values from appendix A. */
const rfc = {
  plaintext: "When I grow up, I want to be a watermelon",
  salt: "DGv6ra1nlYgDCS1FRnbzlw",
  asPublic:
    "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
  asPrivate: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
  uaPublic:
    "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  authSecret: "BTBZMqHH6r4Tts7J_aSIgg",
  body:
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml" +
    "mlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPT" +
    "pK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
};

/** Our own, for the shape checks. The private half never leaves a test. */
const phone = {
  p256dh: rfc.uaPublic,
  auth: rfc.authSecret,
};

const encrypt = () =>
  encryptPayload(
    new TextEncoder().encode(JSON.stringify({ title: "APX-1943", body: "05:30 from Wilmslow" })),
    fromB64url(phone.p256dh),
    fromB64url(phone.auth),
  );

describe("the push encryption", () => {
  it("reproduces the worked example in RFC 8291 byte for byte", async () => {
    const got = await encryptPayload(
      new TextEncoder().encode(rfc.plaintext),
      fromB64url(rfc.uaPublic),
      fromB64url(rfc.authSecret),
      {
        salt: fromB64url(rfc.salt),
        asPublic: fromB64url(rfc.asPublic),
        asPrivate: rfc.asPrivate,
      },
    );
    expect(toB64url(got)).toBe(rfc.body);
  });

  it("writes the 86 octet header the standard describes", async () => {
    const body = await encrypt();
    // 16 salt, 4 record size, 1 key length, 65 key
    expect(body[20]).toBe(65);
    expect(new DataView(body.buffer, body.byteOffset).getUint32(16)).toBe(4096);
    expect(body[21]).toBe(4); // uncompressed point
  });

  it("uses a fresh salt and a fresh key every time", async () => {
    const [one, two] = await Promise.all([encrypt(), encrypt()]);
    expect(toB64url(one.slice(0, 16))).not.toBe(toB64url(two.slice(0, 16)));
    expect(toB64url(one.slice(21, 86))).not.toBe(toB64url(two.slice(21, 86)));
  });

  it("is longer than what went in, by the delimiter and the tag", async () => {
    const text = JSON.stringify({ title: "APX-1943", body: "05:30 from Wilmslow" });
    const body = await encrypt();
    expect(body.length).toBe(86 + new TextEncoder().encode(text).length + 1 + 16);
  });
});

describe("proving who the message is from", () => {
  const keys = {
    publicKey: rfc.asPublic,
    privateKey: rfc.asPrivate,
    subject: "mailto:office@apexiavip.com",
  };

  it("names the push service it is addressed to, and nothing else", async () => {
    const header = await vapidAuthorization(
      "https://fcm.googleapis.com/fcm/send/abc123",
      keys,
      Date.parse("2026-12-31T12:00:00Z"),
    );
    const token = header.slice("vapid t=".length, header.indexOf(", k="));
    const claim = JSON.parse(
      new TextDecoder().decode(fromB64url(token.split(".")[1])),
    );
    // The origin only: a token that carried the whole endpoint would hand the
    // push service a subscription address it has no business being given
    expect(claim.aud).toBe("https://fcm.googleapis.com");
    expect(claim.sub).toBe("mailto:office@apexiavip.com");
    expect(claim.exp).toBe(Math.floor(Date.parse("2026-12-31T12:00:00Z") / 1000) + 43200);
  });

  it("carries our public key, so the service can check the signature", async () => {
    const header = await vapidAuthorization("https://push.example.net/x", keys);
    expect(header.endsWith(`, k=${rfc.asPublic}`)).toBe(true);
  });

  it("signs it with the matching private key", async () => {
    const header = await vapidAuthorization("https://push.example.net/x", keys);
    const token = header.slice("vapid t=".length, header.indexOf(", k="));
    const [head, claim, signature] = token.split(".");
    const point = fromB64url(rfc.asPublic);
    const pub = await crypto.subtle.importKey(
      "jwk",
      {
        kty: "EC",
        crv: "P-256",
        x: toB64url(point.slice(1, 33)),
        y: toB64url(point.slice(33, 65)),
        ext: true,
      },
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
    const good = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      pub,
      new Uint8Array(fromB64url(signature)),
      new TextEncoder().encode(`${head}.${claim}`),
    );
    expect(good).toBe(true);
  });

  it("says it is an ES256 token, which is the only kind accepted", async () => {
    const header = await vapidAuthorization("https://push.example.net/x", keys);
    const token = header.slice("vapid t=".length, header.indexOf(", k="));
    expect(JSON.parse(new TextDecoder().decode(fromB64url(token.split(".")[0])))).toEqual({
      typ: "JWT",
      alg: "ES256",
    });
  });
});
