-- Child and booster seats on a booking.
--
-- Asked for by the office on New Year's Day: "Can we have an option to add
-- car seats / baby seats rather than adding into the notes". They had been
-- typing it into the note because the desk form never had a box for it, and a
-- note is read by whoever happens to read it.
--
-- A seat is not a remark, it is a job to do before the car sets off, and the
-- person who has to do it is the chauffeur. So it is stored as a count and
-- shown on his screen with the job, next to the children a member's own
-- booking already declares.
--
-- Zero, not null, because the desk answers this on every booking now, and a
-- count that might be missing would have to be shown as "not known" on a
-- screen where that reads as worrying rather than as none.

alter table public.bookings
  add column if not exists child_seats integer not null default 0,
  add column if not exists booster_seats integer not null default 0;

comment on column public.bookings.child_seats is
  'Rear-facing or forward-facing child seats the office has asked for.';
comment on column public.bookings.booster_seats is
  'Booster cushions the office has asked for.';
