/**
 * Who a desk can invite, and who pays.
 *
 * Two invitations that must not become one. A player gets the app: their own
 * journeys, their own bookings, their own invoices, and nothing of the squad's.
 * A member of the club's operations staff gets the desk itself, which is the
 * whole squad's movements and the power to hand it to somebody else. Mixing
 * them up either way is the failure that matters: a player holding the desk
 * can read where every team mate is going.
 *
 * And the payer, because a desk books journeys that are sometimes the club's
 * and sometimes the passenger's own, and an untouched form has to keep
 * meaning what every desk booking before this one meant.
 *
 * This drives the real handler.
 *
 *   npm run test:invite
 */
import * as esbuild from "esbuild";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const stubs = join(here, "..", "desk-smoke");
const out = join(await mkdtemp(join(tmpdir(), "invite-")), "fn.mjs");
await esbuild.build({
  entryPoints: [join(here, "..", "..", "supabase", "functions", "corporate-booking", "index.ts")],
  bundle: true, format: "esm", platform: "node", outfile: out,
  plugins: [{ name: "stubs", setup(b) {
    b.onResolve({ filter: /^https:\/\/deno\.land\/std.*http\/server\.ts$/ }, () => ({ path: join(stubs, "stub-server.ts") }));
    b.onResolve({ filter: /^https:\/\/esm\.sh\/@supabase\/supabase-js/ }, () => ({ path: join(stubs, "stub-supabase.ts") }));
  }}],
});

globalThis.Deno = { env: { get: (k) => ({
  SUPABASE_URL: "https://x.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "svc",
  RESEND_API_KEY: "resend",
  DISPATCH_TRANSFER_REFERENCE: "TESTREF",
}[k]) } };
globalThis.fetch = async () => Response.json({});

await import(pathToFileURL(out).href);
const handler = globalThis.__handler;

const TOKEN = `x.${Buffer.from(JSON.stringify({ session_id: "s1" })).toString("base64url")}.y`;

const call = async (body) => {
  const res = await handler(new Request("https://x/corporate-booking", {
    method: "POST",
    headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }));
  return { status: res.status, body: await res.json() };
};

let failures = 0;
const ok = (what, got, want) => {
  const same = JSON.stringify(got) === JSON.stringify(want);
  if (!same) failures += 1;
  console.log(`${same ? "ok  " : "FAIL"}  ${what}${same ? "" : `: got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`}`);
};

/** A desk user on the women's desk, with a squad to invite. */
const setUp = (groups = null) => {
  globalThis.__isAdmin = false;
  globalThis.__created = [];
  globalThis.__writes.length = 0;
  globalThis.__createFails = false;
  globalThis.__tables = {
    mfa_sessions: [{ id: "s1", session_id: "s1" }],
    profiles: [{
      id: "user-1", status: "active", corporate: "mcfcw", corporate_groups: groups,
      full_name: "Sam Parsons", email: "sam.parsons@example.com", phone: "+447700900123",
    }],
    corporate_passengers: [
      { id: "p-1", corporate: "mcfcw", name: "Khadija Shaw", grp: "First Team", active: true,
        is_group: false, phone: "+447700900001", email: "", member_user_id: null },
      { id: "p-2", corporate: "mcfcw", name: "Sam Parsons", grp: "Management", active: true,
        is_group: false, phone: "", email: "sam.parsons@example.com", member_user_id: null },
      { id: "p-3", corporate: "mcfcw", name: "Guests", grp: "Management", active: true,
        is_group: true, phone: "", email: "guests@example.com", member_user_id: null },
      { id: "p-4", corporate: "mcfcw", name: "Alex Greenwood", grp: "First Team", active: true,
        is_group: false, phone: "+447700900004", email: "", member_user_id: "already-a-member" },
      { id: "p-5", corporate: "mcfc", name: "Erling Haaland", grp: "First Team", active: true,
        is_group: false, phone: "+447700900005", email: "", member_user_id: null },
    ],
    bookings: [],
  };
};

const wrote = (table, op) => globalThis.__writes.filter((w) => w.table === table && w.op === op);

console.log("\ninviting a player to the app");

setUp();
let res = await call({ action: "invite_passenger", id: "p-1", phone: "+447700900001" });
ok("a player on the desk can be invited", res.status, 200);
ok("and an account is made", globalThis.__created.length, 1);
ok("in their own name", globalThis.__created[0]?.user_metadata?.full_name, "Khadija Shaw");

const profileWrites = wrote("profiles", "insert");
ok("the membership carries no desk", profileWrites[0]?.payload?.corporate, undefined);
ok("and no group limit", profileWrites[0]?.payload?.corporate_groups, undefined);
ok("nothing puts them on a desk afterwards", wrote("profiles", "update").length, 0);
ok("and the list records that they are on the app", wrote("corporate_passengers", "update").length, 1);

setUp();
res = await call({ action: "invite_passenger", id: "p-5", phone: "+447700900005" });
ok("somebody on another desk cannot be invited", res.status, 400);
ok("and is not even named back", res.body.error, "Unknown passenger");
ok("no account is made", globalThis.__created.length, 0);

setUp();
res = await call({ action: "invite_passenger", id: "p-3", email: "guests@example.com" });
ok("a party is nobody to invite", res.status, 400);

setUp();
res = await call({ action: "invite_passenger", id: "p-4", phone: "+447700900004" });
ok("somebody already on the app is not invited twice", res.status, 400);
ok("and is told where to sign in", res.body.error.includes("apexiavip.com/login"), true);

setUp();
res = await call({ action: "invite_passenger", id: "p-1" });
ok("an invitation with nowhere to send it is refused", res.status, 400);

setUp();
res = await call({ action: "invite_passenger", id: "p-1", phone: "07700900001" });
ok("a mobile that is not international is refused", res.status, 400);

setUp();
res = await call({ action: "invite_passenger", id: "p-1", phone: "+353871234567" });
ok("a mobile we cannot text, with no email, is refused", res.status, 400);

setUp();
globalThis.__createFails = "A user with this phone or email already exists";
res = await call({ action: "invite_passenger", id: "p-1", phone: "+447700900001" });
ok("a failed account leaves the row invitable again", wrote("corporate_passengers", "update").length, 0);

console.log("\ngiving somebody the desk");

setUp();
res = await call({ action: "invite_desk", full_name: "Club PA", email: "pa@example.com" });
ok("an unrestricted desk user can hand over the desk", res.status, 200);
const deskWrites = wrote("profiles", "update");
ok("and the new account gets this desk", deskWrites[0]?.payload?.corporate, "mcfcw");
ok("unrestricted", deskWrites[0]?.payload?.corporate_groups, null);

setUp(["First Team"]);
res = await call({ action: "invite_desk", full_name: "Club PA", email: "pa@example.com" });
ok("a group-limited assistant cannot", res.status, 403);
ok("nobody is created", globalThis.__created.length, 0);

setUp();
res = await call({ action: "invite_desk", full_name: "Club PA" });
ok("the desk needs an email, since it is a computer product", res.status, 400);

setUp();
res = await call({ action: "invite_desk", email: "pa@example.com" });
ok("and a name", res.status, 400);

console.log("\nan executive's saved address");

/*
 * The address book is scoped by group in the policy, so a First Team
 * assistant cannot read an executive's home address. This function runs as
 * the service role, which the policy does not apply to, so the one path that
 * could never show that address could still delete it.
 */
const withAddresses = (groups) => {
  setUp(groups);
  globalThis.__tables.corporate_passengers.push(
    { id: "x-1", corporate: "mcfcw", name: "A Chairman", grp: "Executives", active: true,
      is_group: false, phone: "", email: "", member_user_id: null }
  );
  globalThis.__tables.corporate_addresses = [
    { id: "a-1", corporate: "mcfcw", passenger_id: "x-1", label: "Home", address: "A private house" },
    { id: "a-2", corporate: "mcfcw", passenger_id: null, label: "Etihad", address: "Etihad Campus" },
    { id: "a-3", corporate: "mcfc", passenger_id: null, label: "Other desk", address: "Elsewhere" },
  ];
};

const deletes = () => wrote("corporate_addresses", "delete").length;

withAddresses(["First Team"]);
res = await call({ action: "address_delete", id: "a-1" });
ok("a limited assistant cannot delete an executive's address", res.status, 400);
ok("and nothing is deleted", deletes(), 0);
ok("and the answer gives nothing away", res.body.error, "Invalid address");

withAddresses(["First Team"]);
await call({ action: "address_delete", id: "a-2" });
ok("the desk's own shared address is still theirs to delete", deletes(), 1);

withAddresses(null);
await call({ action: "address_delete", id: "a-1" });
ok("an unrestricted desk user can delete it", deletes(), 1);

withAddresses(null);
res = await call({ action: "address_delete", id: "a-3" });
ok("nobody can reach another desk's address", res.status, 400);
ok("and nothing is deleted", deletes(), 0);

console.log("\nwho the journey is invoiced to");

/** One car, one passenger, enough for the handler to accept it. */
const aBooking = (extra = {}) => ({
  travelDate: "2027-07-14",
  cars: [{
    vehicle: "S-Class",
    time: "09:30",
    stops: [
      { type: "pickup", address: "Etihad Campus, Manchester", time: "09:30",
        passengers: ["Khadija Shaw"], counts: {} },
      { type: "dropoff", address: "Manchester Airport", passengers: [], counts: {} },
    ],
  }],
  ...extra,
});

const bookingRow = () => {
  const ins = wrote("bookings", "insert");
  const payload = ins[ins.length - 1]?.payload;
  return Array.isArray(payload) ? payload[0] : payload;
};

setUp();
await call(aBooking());
// Dispatch itself is not standing up in here, so the journey being written
// down is as far as this goes. Which is the part that carries the bill.
ok("a booking is written down", !!bookingRow(), true);
ok("and is the club's bill when nobody says otherwise", bookingRow()?.payer, "club");

setUp();
await call(aBooking({ payer: "passenger" }));
ok("saying the passenger pays is recorded", bookingRow()?.payer, "passenger");

setUp();
await call(aBooking({ payer: "whoever" }));
ok("anything else is the club, never nobody", bookingRow()?.payer, "club");

console.log(failures === 0 ? "\nthe app and the desk are given out separately, and the bill is placed\n" : `\n${failures} failing\n`);
process.exit(failures === 0 ? 0 : 1);
