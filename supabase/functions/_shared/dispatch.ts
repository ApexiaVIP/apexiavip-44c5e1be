/**
 * How we sign in to Dispatch's booking transfer API.
 *
 * Dever changed the authorisation in October 2026: the password is now a
 * transfer API key issued to each Dispatch company, instead of the transfer
 * reference. The reference still goes in the URL, which was the point of the
 * change: the same string was being used to address the company and to prove
 * who was calling.
 *
 * Every call we make is addressed to our own Dispatch company, so the
 * password is our own key in all of them.
 *
 * The old reference keeps working for now, by Dever's own account, so the key
 * is preferred when it is set and the reference is used when it is not. That
 * way the changeover is one secret being added rather than a deployment that
 * has to land at the same moment.
 */
export const transferAuth = (apiKey?: string | null, reference?: string | null) => {
  const password = (apiKey ?? "").trim() || (reference ?? "").trim();
  return btoa(`TRANSFERAPIUSER:${password}`);
};

/** True once the key is in place, for anything that wants to say so */
export const usingTransferKey = (apiKey?: string | null) => !!(apiKey ?? "").trim();

/**
 * Where Dispatch is.
 *
 * Dever's address was written into seven places across five functions, so
 * pointing the platform at anything else, a replacement desk or a copy to
 * test against, meant editing and deploying five functions rather than
 * changing a setting. DISPATCH_BASE_URL is that setting. Left unset it is
 * Dever, which is where it has always pointed, so nothing moves until
 * somebody decides it should.
 */
const dispatchBase = () => {
  // Blank, not just unset. A secret can be created with nothing in it, and an
  // empty base would quietly build a relative address that reaches nothing.
  const chosen = (Deno.env.get("DISPATCH_BASE_URL") ?? "").trim();
  return (chosen || "https://dispatch.deversoftware.com").replace(/\/+$/, "");
};

const transferUrl = (reference: string, asking: string) =>
  `${dispatchBase()}/Dispatch/Transfer/?TransferToReference=${encodeURIComponent(reference)}&${asking}`;

/** Sending a booking over, whether it is new or an amendment. */
export const bookingTransferUrl = (reference: string) =>
  transferUrl(reference, "BookedBy=Website");

/** Asking what has become of bookings we have already sent. */
export const statusTransferUrl = (reference: string) =>
  transferUrl(reference, "CheckBookingStatus=true");

/**
 * Where Concourse is, when the desk has been moved onto it.
 *
 * Some things only Concourse can take: a chauffeur's own paperwork has no
 * equivalent on Dever's transfer API, and posting a photograph of somebody's
 * badge at an address that has no route for it would be worse than refusing.
 * So this answers only once DISPATCH_BASE_URL has actually been pointed
 * somewhere, and null while the platform is still talking to Dever, which
 * lets the caller say "not switched on yet" rather than fail obscurely.
 */
export const concourseBase = (): string | null => {
  /*
   * Its own setting, falling back to the cutover one.
   *
   * DISPATCH_BASE_URL is not a switch for this. It is where every booking
   * transfer and every status check goes, so pointing it at Concourse moves
   * the whole desk off Dever in one go, and it has to be done at the same
   * moment as the transfer key or bookings stop being accepted anywhere.
   * Nobody wanted that this week: they wanted a chauffeur to be able to send
   * their badge in while the office carries on working Dispatch.
   *
   * So the paperwork leg gets its own address. Set CONCOURSE_BASE_URL and it
   * is on, with nothing else moved. Left unset, this behaves exactly as it
   * did, which is off until the cutover.
   */
  const own = (Deno.env.get("CONCOURSE_BASE_URL") ?? "").trim().replace(/\/+$/, "");
  const chosen = own || (Deno.env.get("DISPATCH_BASE_URL") ?? "").trim().replace(/\/+$/, "");
  if (!chosen) return null;
  // A secret can be set to anything, so a value that is not an address at all
  // is treated as not set rather than thrown at the chauffeur.
  let host: string;
  try {
    host = new URL(chosen).hostname;
  } catch {
    return null;
  }
  if (/deversoftware\.com$/i.test(host)) return null;
  return chosen;
};

/**
 * The key the platform presents to Concourse, which is not Dever's.
 *
 * DISPATCH_TRANSFER_API_KEY is the password Dever issued for our Dispatch
 * company. Concourse checks its own TRANSFER_API_KEY, and the two are
 * different strings, so while the platform is still sending bookings to
 * Dever there is no single value that satisfies both. Reusing the one secret
 * worked only on the assumption that everything had already moved.
 *
 * CONCOURSE_TRANSFER_API_KEY is Concourse's. Set it and the paperwork leg
 * signs in with the right key while the booking leg keeps using Dever's.
 * Unset, it falls back, so the cutover arrangement still works unchanged.
 */
export const concourseKey = (): string =>
  (Deno.env.get("CONCOURSE_TRANSFER_API_KEY") ?? "").trim();
