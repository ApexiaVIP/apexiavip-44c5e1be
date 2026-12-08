import { supabase } from "@/integrations/supabase/client";
import type { PlaceSuggestion } from "@/lib/mfa";

/** One place a member is collected from or taken to */
export interface SavedAddress {
  id: string;
  label: string;
  line1: string;
  line2: string;
  town: string;
  postcode: string;
  country: string;
  is_home: boolean;
  is_work: boolean;
}

/** The address fields a booking asks for, without the label */
export type AddressFields = Omit<SavedAddress, "id" | "label" | "is_home" | "is_work">;

/** Which of a member's fixed places this is, if it is one of them */
export type AddressKind = "home" | "work" | "other";

export const kindOf = (a: Pick<SavedAddress, "is_home" | "is_work">): AddressKind =>
  a.is_home ? "home" : a.is_work ? "work" : "other";

export const blankAddress = (): AddressFields => ({
  line1: "",
  line2: "",
  town: "",
  postcode: "",
  country: "United Kingdom",
});

/** What a saved address reads as in a list or on a chip */
export const addressLine = (a: Pick<SavedAddress, "line1" | "line2" | "town" | "postcode">) =>
  [a.line1, a.line2, a.town, a.postcode].map((p) => (p ?? "").trim()).filter(Boolean).join(", ");

/**
 * Home, then work, then alphabetical.
 *
 * Between them home and work are both ends of most journeys made, so they are
 * worth a fixed place in the list rather than wherever their names happen to
 * fall. Everything else is in name order, which is at least predictable.
 */
const rank = (a: { is_home: boolean; is_work?: boolean }) => (a.is_home ? 0 : a.is_work ? 1 : 2);

export const sortAddresses = <T extends { label: string; is_home: boolean; is_work?: boolean }>(
  rows: T[],
): T[] =>
  rows.slice().sort((a, b) => {
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    return a.label.localeCompare(b.label);
  });

/** Whether this name is already in the book, ignoring the one being edited */
export const labelTaken = (
  rows: Pick<SavedAddress, "id" | "label">[],
  label: string,
  exceptId?: string,
) => {
  const want = label.trim().toLowerCase();
  if (!want) return false;
  return rows.some((r) => r.id !== exceptId && r.label.trim().toLowerCase() === want);
};

/**
 * Whether two addresses are the same door.
 *
 * The street and the postcode decide it. What a member adds afterwards, a flat
 * number or a gate code on the second line, is a note for the chauffeur rather
 * than a different address, and should not make the booking form forget which
 * saved address it is looking at.
 */
export const sameDoor = (
  a: { line1: string; postcode: string },
  b: { line1: string; postcode: string },
) => {
  const street = (v: string) => v.trim().toLowerCase().replace(/\s+/g, " ");
  const code = (v: string) => v.replace(/\s+/g, "").toLowerCase();
  return (
    street(a.line1) !== "" &&
    street(a.line1) === street(b.line1) &&
    code(a.postcode) === code(b.postcode)
  );
};

/** An address is only worth saving if a car could be sent to it */
export const addressUsable = (a: AddressFields) =>
  !!a.line1.trim() && !!(a.town.trim() || a.postcode.trim());

export const fromPlace = (s: PlaceSuggestion): AddressFields => ({
  line1: s.line1 ?? "",
  line2: s.line2 ?? "",
  town: s.town ?? "",
  postcode: s.postcode ?? "",
  country: s.country || "United Kingdom",
});



/*
 * An empty book rather than an error, for the minutes between the app
 * reaching the members and the table being there.
 *
 * Postgres answers 42P01 for a table that does not exist. A member opening
 * their profile in that window has nothing saved, which is true, and should
 * not be shown a database error to tell them so.
 */
export const isMissingTable = (error: { code?: string } | null) => error?.code === "42P01";

/*
 * Postgres answers 42703 for a column that is not there.
 *
 * This project's migrations are applied by hand, so the application can reach
 * the members before the column it wants does. Rather than every member's
 * address book failing in that window, the work address is simply not there
 * yet: nothing is marked as work, and the moment the column exists it starts
 * working with no further deploy.
 */
export const isMissingColumn = (error: { code?: string } | null) => error?.code === "42703";

let workColumnMissing = false;

/*
 * Every column rather than a named list, so that a column this code knows
 * about but the database has not been given yet cannot fail the read. It is a
 * member's own handful of rows, so there is nothing to save by being choosy.
 */
export const listAddresses = async (memberId: string): Promise<SavedAddress[]> => {
  const { data, error } = await supabase
    .from("saved_addresses")
    .select("*")
    .eq("member_id", memberId);
  if (error) {
    if (isMissingTable(error)) return [];
    throw error;
  }
  const rows = data ?? [];
  // What came back says whether this database has a work address at all
  if (rows.length > 0) workColumnMissing = rows[0].is_work === undefined;
  return sortAddresses(
    rows.map((r) => ({
      id: r.id,
      label: r.label,
      line1: r.line1,
      line2: r.line2,
      town: r.town,
      postcode: r.postcode,
      country: r.country,
      is_home: r.is_home,
      is_work: r.is_work ?? false,
    })),
  );
};

/*
 * Only one address can be home, and only one can be work, which the database
 * enforces, so the old one is stood down before the new one is written. Doing
 * it the other way round would be refused.
 */
const standDown = async (memberId: string, column: "is_home" | "is_work", exceptId?: string) => {
  let q = supabase
    .from("saved_addresses")
    .update({ [column]: false })
    .eq("member_id", memberId)
    .eq(column, true);
  if (exceptId) q = q.neq("id", exceptId);
  const { error } = await q;
  if (error && !isMissingColumn(error)) throw error;
};

export interface AddressInput extends AddressFields {
  id?: string;
  label: string;
  is_home: boolean;
  is_work: boolean;
}

export const saveAddress = async (memberId: string, input: AddressInput) => {
  if (input.is_home) await standDown(memberId, "is_home", input.id);
  if (input.is_work && !workColumnMissing) await standDown(memberId, "is_work", input.id);

  const row = {
    member_id: memberId,
    label: input.label.trim(),
    line1: input.line1.trim(),
    line2: input.line2.trim(),
    town: input.town.trim(),
    postcode: input.postcode.trim().toUpperCase(),
    country: input.country.trim() || "United Kingdom",
    is_home: input.is_home,
    is_work: input.is_work,
  };

  type Row = typeof row & { is_work?: boolean };
  const write = (r: Row | Omit<Row, "is_work">) =>
    input.id
      ? supabase
          .from("saved_addresses")
          .update({ ...r, updated_at: new Date().toISOString() })
          .eq("id", input.id)
          .eq("member_id", memberId)
      : supabase.from("saved_addresses").insert(r);

  const { is_work, ...withoutWork } = row;
  let { error } = await write(workColumnMissing ? withoutWork : row);
  if (error && isMissingColumn(error)) {
    workColumnMissing = true;
    ({ error } = await write(withoutWork));
  }
  if (error) throw error;
};

export const removeAddress = async (memberId: string, id: string) => {
  const { error } = await supabase
    .from("saved_addresses")
    .delete()
    .eq("id", id)
    .eq("member_id", memberId);
  if (error) throw error;
};
